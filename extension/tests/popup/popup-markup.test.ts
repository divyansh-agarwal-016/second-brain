import { describe, expect, it } from "vitest";
import html from "../../src/popup/popup.html?raw";
import script from "../../src/popup/popup.ts?raw";

/**
 * popup.ts looks every element up by id at load time and throws if one is
 * missing, which would leave the popup blank in both browsers. There is no DOM
 * test environment, so check the markup and script against each other as text.
 */

const htmlIds = [...html.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]!);
const scriptIds = [...script.matchAll(/byId<[^>]+>\("([^"]+)"\)/g)].map((match) => match[1]!);

describe("popup markup", () => {
  it("finds the element lookups in popup.ts", () => {
    expect(scriptIds.length).toBeGreaterThan(20);
  });

  it("defines every element popup.ts looks up", () => {
    expect(scriptIds.filter((id) => !htmlIds.includes(id))).toEqual([]);
  });

  it("has no duplicate ids", () => {
    expect(htmlIds.filter((id, index) => htmlIds.indexOf(id) !== index)).toEqual([]);
  });

  it("labels every review field", () => {
    for (const id of ["field-title", "field-url", "field-type"]) {
      expect(html).toContain(`<label for="${id}">`);
    }
  });

  it("points each aria-describedby at an existing element", () => {
    const described = [...html.matchAll(/aria-describedby="([^"]+)"/g)].flatMap((match) =>
      match[1]!.split(/\s+/),
    );

    expect(described.length).toBeGreaterThan(0);
    expect(described.filter((id) => !htmlIds.includes(id))).toEqual([]);
  });

  it("loads only the bundled local script, with no inline script", () => {
    const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];

    expect(scripts).toHaveLength(1);
    expect(scripts[0]![1]).toContain('src="popup.js"');
    expect(scripts[0]![2]!.trim()).toBe("");
    expect(html).not.toMatch(/\son[a-z]+=/i);
  });
});

describe("Notion links in the popup", () => {
  it.each(["open-in-notion", "open-existing"])(
    "opens %s in a new tab without giving it access to the popup",
    (id) => {
      const tag = html.match(new RegExp(`<a\\b[^>]*\\bid="${id}"[^>]*>`))?.[0];

      expect(tag).toBeDefined();
      expect(tag).toMatch(/\starget="_blank"/);
      expect(tag).toMatch(/\srel="noopener noreferrer"/);
    },
  );

  it("offers Save Anyway only as an explicit, non-submitting button", () => {
    expect(html).toMatch(/<button id="save-anyway" type="button">/);
  });
});
