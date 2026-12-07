import { build } from "esbuild";
import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveBackendUrl } from "./backend-url.mjs";

const rootDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

function argument(name) {
  const index = process.argv.indexOf(name);
  return index === -1 ? undefined : process.argv[index + 1];
}

const target = argument("--target");
const mode = argument("--mode") ?? "development";

if ((target !== "chrome" && target !== "firefox") || (mode !== "development" && mode !== "production")) {
  console.error(
    "Usage: node scripts/build.mjs --target chrome|firefox [--mode development|production]",
  );
  process.exit(1);
}

let backendUrl;
try {
  backendUrl = resolveBackendUrl(process.env.SBC_API_URL, mode);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
const backendOrigin = new URL(backendUrl).origin;

const outDir = path.join(rootDir, "dist", target);
const manifestSource = path.join(
  rootDir,
  "extension",
  "manifests",
  `manifest.${target}.json`,
);

async function copyFile(from, to) {
  const destination = path.join(outDir, to);
  await mkdir(path.dirname(destination), { recursive: true });
  await cp(path.join(rootDir, from), destination);
}

async function assertFileExists(relativePath) {
  try {
    await stat(path.join(outDir, relativePath));
  } catch {
    throw new Error(
      `Build validation failed: ${target} manifest references missing file "${relativePath}".`,
    );
  }
}

/**
 * Zod re-exports all of its ~50 translations as `z.locales`, and esbuild
 * cannot drop an `export * as` namespace, so they made up nearly half of the
 * background bundle (about 380 KB). The extension never selects a locale:
 * Zod installs English itself, importing locales/en.js directly. Only the
 * index of translations is replaced, keeping `locales.en`. If Zod moves the
 * file the filter simply matches nothing and the bundle is larger, not broken.
 */
const zodEnglishOnly = {
  name: "zod-english-only",
  setup(pluginBuild) {
    pluginBuild.onLoad({ filter: /[\\/]zod[\\/]v4[\\/]locales[\\/]index\.js$/ }, (args) => ({
      contents: 'export { default as en } from "./en.js";\n',
      resolveDir: path.dirname(args.path),
      loader: "js",
    }));
  },
};

await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });

await build({
  absWorkingDir: rootDir,
  entryPoints: {
    "popup/popup": "extension/src/popup/popup.ts",
    "options/options": "extension/src/options/options.ts",
    "background/background": "extension/src/background/index.ts",
    "ui/theme-init": "extension/src/ui/theme-init.ts",
  },
  outdir: outDir,
  bundle: true,
  format: "iife",
  platform: "browser",
  target: target === "chrome" ? "chrome114" : "firefox115",
  sourcemap: false,
  // Readable output: store reviewers (and you) can inspect the bundle.
  minify: false,
  define: {
    __SBC_BUILD_MODE__: JSON.stringify(mode),
    __SBC_DEFAULT_BACKEND_URL__: JSON.stringify(backendUrl),
  },
  plugins: [zodEnglishOnly],
  logLevel: "info",
});

const filesToCopy = [
  ["extension/src/popup/popup.html", "popup/popup.html"],
  ["extension/src/popup/popup.css", "popup/popup.css"],
  ["extension/src/options/options.html", "options/options.html"],
  ["extension/src/options/options.css", "options/options.css"],
  ["extension/src/ui/theme.css", "ui/theme.css"],
  [`extension/manifests/manifest.${target}.json`, "manifest.json"],
];

for (const [from, to] of filesToCopy) {
  await copyFile(from, to);
}

// Chrome-only popup spacing (see the file's header). Appended rather than
// linked, so popup.html is shared and the Firefox build is unaffected.
if (target === "chrome") {
  const popupCss = path.join(outDir, "popup", "popup.css");
  const chromeCss = await readFile(
    path.join(rootDir, "extension", "src", "popup", "popup.chrome.css"),
    "utf8",
  );
  await writeFile(popupCss, `${await readFile(popupCss, "utf8")}\n${chromeCss}`);
}

await cp(
  path.join(rootDir, "extension", "assets", "icons"),
  path.join(outDir, "icons"),
  { recursive: true },
);

const manifestPath = path.join(outDir, "manifest.json");
const manifest = JSON.parse(await readFile(manifestPath, "utf8"));

// Host access: the configured backend. A development build also keeps the
// local addresses from the source manifest; a production build has only the
// hosted API, so it contains no localhost permission.
const backendPattern = `${backendOrigin}/*`;
const localPatterns = (manifest.host_permissions ?? []).filter((pattern) =>
  /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(pattern),
);
manifest.host_permissions =
  mode === "production"
    ? [backendPattern]
    : [...new Set([...localPatterns, backendPattern])];
await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

if (manifest.manifest_version !== 3) {
  throw new Error("Build validation failed: expected Manifest V3.");
}

const backgroundFile =
  manifest.background?.service_worker ?? manifest.background?.scripts?.[0];

if (target === "chrome" && !manifest.background?.service_worker) {
  throw new Error(
    "Build validation failed: the Chrome manifest must use background.service_worker.",
  );
}

if (target === "firefox" && !manifest.background?.scripts?.length) {
  throw new Error(
    "Build validation failed: the Firefox manifest must use background.scripts.",
  );
}

const referencedFiles = [
  manifest.action?.default_popup,
  manifest.options_ui?.page,
  backgroundFile,
  "popup/popup.js",
  "options/options.js",
  "ui/theme-init.js",
  "ui/theme.css",
  ...Object.values(manifest.icons ?? {}),
  ...Object.values(manifest.action?.default_icon ?? {}),
].filter(Boolean);

for (const relativePath of new Set(referencedFiles)) {
  await assertFileExists(relativePath);
}

async function listFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true, recursive: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath ?? entry.path, entry.name));
}

// A production build must not depend on this computer or carry secrets.
if (mode === "production") {
  const forbidden = [
    [/\bhttps?:\/\/(localhost|127\.0\.0\.1|\[::1\])/, "a local backend URL"],
    [/api\.notion\.com/, "a direct Notion API address"],
    [/\b(ntn_|secret_)[A-Za-z0-9]{20,}/, "something that looks like a Notion token"],
    [/\bunsafe-eval\b/, "unsafe-eval"],
  ];
  for (const file of await listFiles(outDir)) {
    if (!/\.(js|html|css|json)$/.test(file)) continue;
    const text = await readFile(file, "utf8");
    for (const [pattern, description] of forbidden) {
      if (pattern.test(text)) {
        throw new Error(
          `Build validation failed: ${path.relative(rootDir, file)} contains ${description}.`,
        );
      }
    }
  }
}

console.log(
  `Built dist/${target} (${mode}) from the shared extension source. Default backend: ${backendUrl}`,
);
