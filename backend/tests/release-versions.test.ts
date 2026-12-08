import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SERVICE_VERSION } from "@sbc/shared";

// A release bumps every version together (docs/store/release-notes.md). This
// lives in the backend workspace only because its tests can read files.
const root = new URL("../../", import.meta.url);
const versionOf = (path: string): string =>
  (JSON.parse(readFileSync(new URL(path, root), "utf8")) as { version: string }).version;

describe("release versions", () => {
  const files = [
    "package.json",
    "shared/package.json",
    "backend/package.json",
    "extension/package.json",
    "extension/manifests/manifest.chrome.json",
    "extension/manifests/manifest.firefox.json",
  ];

  it("are the same everywhere, including the API's reported version", () => {
    const versions = Object.fromEntries(files.map((file) => [file, versionOf(file)]));
    for (const version of Object.values(versions)) {
      expect(version).toBe(SERVICE_VERSION);
    }
  });

  it("use a version format both stores accept (1 to 4 dot-separated numbers)", () => {
    expect(SERVICE_VERSION).toMatch(/^\d+(\.\d+){0,3}$/);
  });
});
