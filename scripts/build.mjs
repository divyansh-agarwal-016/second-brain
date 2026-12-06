import { build } from "esbuild";
import { cp, mkdir, readFile, rm, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

const targetIndex = process.argv.indexOf("--target");
const target = targetIndex === -1 ? undefined : process.argv[targetIndex + 1];

if (target !== "chrome" && target !== "firefox") {
  console.error("Usage: node scripts/build.mjs --target chrome|firefox");
  process.exit(1);
}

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
  },
  outdir: outDir,
  bundle: true,
  format: "iife",
  platform: "browser",
  target: target === "chrome" ? "chrome114" : "firefox115",
  sourcemap: false,
  logLevel: "info",
});

const filesToCopy = [
  ["extension/src/popup/popup.html", "popup/popup.html"],
  ["extension/src/popup/popup.css", "popup/popup.css"],
  ["extension/src/options/options.html", "options/options.html"],
  ["extension/src/options/options.css", "options/options.css"],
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

const manifest = JSON.parse(await readFile(path.join(outDir, "manifest.json"), "utf8"));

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
  ...Object.values(manifest.icons ?? {}),
  ...Object.values(manifest.action?.default_icon ?? {}),
].filter(Boolean);

for (const relativePath of new Set(referencedFiles)) {
  await assertFileExists(relativePath);
}

console.log(`Built dist/${target} from the shared extension source.`);
