import { build } from "esbuild";
import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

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

const DEVELOPMENT_BACKEND_URL = "http://localhost:3000";
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * The backend the extension uses until the user changes it in Settings.
 * Development: SBC_API_URL or http://localhost:3000.
 * Production: SBC_API_URL is required, must be https and must not be local.
 */
function resolveBackendUrl() {
  const configured = process.env.SBC_API_URL?.trim();

  if (!configured) {
    if (mode === "production") {
      throw new Error(
        "A production build needs the hosted API URL: set SBC_API_URL, for example SBC_API_URL=https://api.example.com npm run build:prod",
      );
    }
    return DEVELOPMENT_BACKEND_URL;
  }

  let url;
  try {
    url = new URL(configured);
  } catch {
    throw new Error(`SBC_API_URL is not a valid URL: ${configured}`);
  }

  if (url.username || url.password || url.search || url.hash) {
    throw new Error("SBC_API_URL must not contain a user name, password, query or #fragment.");
  }
  const local = LOOPBACK_HOSTS.has(url.hostname);
  if (mode === "production" && (url.protocol !== "https:" || local)) {
    throw new Error(`SBC_API_URL must be an https:// address of the hosted API for a production build, not ${url.origin}.`);
  }
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) {
    throw new Error("SBC_API_URL must use https:// (http:// is only allowed for localhost).");
  }
  return url.href.replace(/\/+$/, "");
}

const backendUrl = resolveBackendUrl();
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
