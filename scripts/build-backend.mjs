/**
 * Bundles the backend into backend/dist/server.js for production, so a host
 * runs it with plain `node` (tsx is a development tool only).
 *
 * The shared workspace (TypeScript source) is bundled in; npm packages stay
 * external and are installed on the host from backend/package.json.
 */
import { build } from "esbuild";
import { readFile, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const backendDir = path.join(rootDir, "backend");
const outFile = path.join(backendDir, "dist", "server.js");

const backendPackage = JSON.parse(await readFile(path.join(backendDir, "package.json"), "utf8"));
const sharedPackage = JSON.parse(await readFile(path.join(rootDir, "shared", "package.json"), "utf8"));
const external = [
  ...Object.keys(backendPackage.dependencies ?? {}),
  ...Object.keys(sharedPackage.dependencies ?? {}),
].filter((name) => name !== "@sbc/shared");

await rm(path.join(backendDir, "dist"), { recursive: true, force: true });

await build({
  absWorkingDir: rootDir,
  entryPoints: ["backend/src/server.ts"],
  outfile: outFile,
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node20",
  external: [...new Set(external)],
  sourcemap: false,
  logLevel: "info",
});

console.log(`Built ${path.relative(rootDir, outFile)}. Start it with: npm run start:backend`);
