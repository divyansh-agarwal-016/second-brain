import { describe, expect, it } from "vitest";
import html from "../src/options/options.html?raw";
import script from "../src/options/options.ts?raw";

/** Same text-level cross-check as the popup: every looked-up id exists. */
const htmlIds = [...html.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]!);
const scriptIds = [...script.matchAll(/byId<[^>]+>\("([^"]+)"\)/g)].map((match) => match[1]!);

describe("options markup", () => {
  it("defines every element options.ts looks up", () => {
    expect(scriptIds.length).toBeGreaterThan(4);
    expect(scriptIds.filter((id) => !htmlIds.includes(id))).toEqual([]);
  });

  it("loads only local scripts: the theme first, in <head>", () => {
    const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];

    expect(scripts.map((match) => match[1]!.trim())).toEqual([
      'src="../ui/theme-init.js"',
      'src="options.js"',
    ]);
    expect(html.indexOf("theme-init.js")).toBeLessThan(html.indexOf("</head>"));
    expect(html).not.toMatch(/\son[a-z]+=/i);
  });

  it("does not hard-code a backend address (the build provides the default)", () => {
    expect(html).not.toMatch(/localhost|127\.0\.0\.1/);
  });
});
