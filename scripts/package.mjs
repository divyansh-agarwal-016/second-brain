/**
 * Builds a production extension and zips it for its store.
 *
 *   SBC_API_URL=https://<your-hosted-api> node scripts/package.mjs --target chrome|firefox
 *
 * Output: dist/packages/second-brain-capture-<target>-<version>.zip, with
 * manifest.json at the root of the zip (what both stores expect). The Firefox
 * build is linted with web-ext first; any lint error stops packaging.
 * Nothing is uploaded or published.
 */
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const targetIndex = process.argv.indexOf("--target");
const target = targetIndex === -1 ? undefined : process.argv[targetIndex + 1];

if (target !== "chrome" && target !== "firefox") {
  console.error("Usage: SBC_API_URL=https://... node scripts/package.mjs --target chrome|firefox");
  process.exit(1);
}

function run(command, args) {
  const result = spawnSync(command, args, { cwd: rootDir, stdio: "inherit" });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

const webExt = path.join(rootDir, "node_modules", ".bin", "web-ext");
const sourceDir = path.join("dist", target);

run(process.execPath, ["scripts/build.mjs", "--target", target, "--mode", "production"]);

if (target === "firefox") {
  run(webExt, ["lint", "--source-dir", sourceDir, "--warnings-as-errors"]);
}

const manifest = JSON.parse(await readFile(path.join(rootDir, sourceDir, "manifest.json"), "utf8"));

// The Firefox add-on ID is permanent once an add-on is listed: AMO ties the
// listing, updates and users' stored settings to it. Refuse to package a
// store upload with the placeholder; choose the real ID first (docs/store/).
const geckoId = manifest.browser_specific_settings?.gecko?.id ?? "";
if (target === "firefox" && /@example\.(com|org|net)$/i.test(geckoId)) {
  console.error(
    `Not packaged: the Firefox add-on ID "${geckoId}" is a placeholder. ` +
      "Set the permanent ID in extension/manifests/manifest.firefox.json before packaging for addons.mozilla.org.",
  );
  process.exit(1);
}

const filename = `second-brain-capture-${target}-${manifest.version}.zip`;

run(webExt, [
  "build",
  "--source-dir",
  sourceDir,
  "--artifacts-dir",
  path.join("dist", "packages"),
  "--filename",
  filename,
  "--overwrite-dest",
]);

console.log(`Packaged dist/packages/${filename}. Not uploaded or published.`);
