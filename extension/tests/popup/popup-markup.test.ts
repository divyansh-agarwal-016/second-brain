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

  it("loads only the bundled local scripts, with no inline script", () => {
    const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];

    // theme-init.js in <head> sets the theme before the first paint;
    // popup.js runs the popup.
    expect(scripts.map((script) => script[1]!.trim())).toEqual([
      'src="../ui/theme-init.js"',
      'src="popup.js"',
    ]);
    for (const script of scripts) expect(script[2]!.trim()).toBe("");
    expect(html).not.toMatch(/\son[a-z]+=/i);
  });

  it("sets the theme in <head>, before the stylesheets and the body", () => {
    const head = html.slice(0, html.indexOf("</head>"));

    expect(head).toContain('src="../ui/theme-init.js"');
    expect(head.indexOf("theme-init.js")).toBeLessThan(head.indexOf("theme.css"));
    expect(head.indexOf("theme.css")).toBeLessThan(head.indexOf("popup.css"));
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

describe("popup controls", () => {
  const tag = (id: string) => html.match(new RegExp(`<[a-z]+\\b[^>]*\\bid="${id}"[^>]*>`))?.[0] ?? "";

  it("has an accessible theme toggle that never submits the form", () => {
    expect(tag("theme-toggle")).toMatch(/^<button\b/);
    expect(tag("theme-toggle")).toMatch(/\stype="button"/);
    expect(tag("theme-toggle")).toMatch(/\saria-label="[^"]+"/);
  });

  it("gives icon-only buttons a name", () => {
    for (const id of ["theme-toggle", "open-settings", "cancel-duplicate"]) {
      expect(tag(id)).toMatch(/\saria-label="[^"]+"/);
    }
  });

  it("keeps every button except Save to Notion from submitting", () => {
    const buttons = [...html.matchAll(/<button\b[^>]*>/g)].map((match) => match[0]);

    expect(buttons.filter((button) => /type="submit"/.test(button))).toEqual([
      expect.stringContaining('id="save-button"'),
    ]);
    expect(buttons.filter((button) => !/type="(button|submit)"/.test(button))).toEqual([]);
  });

  it("does not focus Save Anyway on its own", () => {
    expect(tag("save-anyway")).not.toMatch(/autofocus/);
  });

  it("links the Edit button to the title and URL editor", () => {
    expect(tag("edit-details")).toMatch(/aria-controls="details-editor"/);
    expect(tag("edit-details")).toMatch(/aria-expanded="false"/);
    expect(htmlIds).toContain("details-editor");
  });

  it("puts Type, Status, Category and Next Action in the two-column grid", () => {
    const grid = html.slice(html.indexOf('class="field-grid"'), html.indexOf('id="field-type-hint"'));

    for (const id of ["field-type", "field-status", "field-category", "field-next-action"]) {
      expect(grid).toContain(`id="${id}"`);
    }
  });
});

describe("popup width (Chrome and Firefox)", async () => {
  const css = (await import("../../src/popup/popup.css?raw")).default;
  const themeCss = (await import("../../src/ui/theme.css?raw")).default;

  it("fixes the width on <body> as a length, never relative to the viewport", () => {
    // Firefox sizes the popup from the content's preferred width and ignores
    // a width on <html> (the popup grew to 800 px); it respects one on
    // <body>. Chrome resolves vw against the popup's small starting
    // viewport, which made it narrower than intended.
    const rules = css.replace(/\/\*[\s\S]*?\*\//g, "");
    expect(rules).toMatch(/(^|\n)body\s*\{[^}]*\bwidth:\s*360px;/);
    expect(rules).not.toMatch(/(^|\n)html\s*\{[^}]*\bwidth:/);
    for (const source of [css, themeCss]) {
      const rules = source.replace(/\/\*[\s\S]*?\*\//g, "");
      expect(rules).not.toMatch(/\d(\.\d+)?(vw|vmin|vmax|dvw|svw|lvw)\b/);
    }
  });

  it("lets the two-column fields shrink instead of overflowing", () => {
    expect(css).toMatch(/\.field-grid\s*\{[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
  });
});
