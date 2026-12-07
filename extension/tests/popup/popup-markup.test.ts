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
    for (const id of ["theme-toggle", "open-settings", "cancel-duplicate", "retry"]) {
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

  it("puts Type, Status, Category and Next Action together in the property list", () => {
    const grid = html.slice(html.indexOf('class="field-grid'), html.indexOf('id="field-type-hint"'));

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
    expect(rules).toMatch(/(^|\n)body\s*\{[^}]*\bwidth:\s*348px;/);
    expect(rules).not.toMatch(/(^|\n)html\s*\{[^}]*\bwidth:/);
    for (const source of [css, themeCss]) {
      const rules = source.replace(/\/\*[\s\S]*?\*\//g, "");
      expect(rules).not.toMatch(/\d(\.\d+)?(vw|vmin|vmax|dvw|svw|lvw)\b/);
    }
  });

  it("lets the stacked cards shrink below a long URL instead of overflowing", () => {
    // A grid item's automatic minimum is its min-content width, so with an
    // auto column a long nowrap URL made the page card wider than the body:
    // Firefox clipped the right side and Chrome widened the popup to fit.
    const rules = css.replace(/\/\*[\s\S]*?\*\//g, "");
    for (const selector of ["main", "\\.review", "\\.details-editor", "\\.field"]) {
      expect(rules).toMatch(new RegExp(`(^|\\n)${selector}\\s*\\{[^}]*grid-template-columns:\\s*minmax\\(0,\\s*1fr\\)`));
    }
    // Filling a wider viewport let Chrome's grown viewport feed back into the body.
    expect(rules).not.toMatch(/(^|\n)body\s*\{[^}]*min-width:\s*100%/);
  });

  it("keeps Save to Notion in view when the note or title makes the popup scroll", async () => {
    // Popups are capped at 600 px tall in both browsers, so a tall note used
    // to push the button below the fold. The bar sticks to the bottom edge
    // and stays inside the form, so it still submits it.
    const html = (await import("../../src/popup/popup.html?raw")).default;
    const form = html.slice(html.indexOf('<form id="review-form"'), html.indexOf("</form>"));
    expect(form).toMatch(/<div class="save-bar">\s*<button id="save-button" type="submit"/);
    const rules = css.replace(/\/\*[\s\S]*?\*\//g, "");
    expect(rules).toMatch(/\.save-bar\s*\{[^}]*position:\s*sticky;[^}]*bottom:\s*0;/);
    expect(rules).toMatch(/(^|\n)textarea\s*\{[^}]*max-height:\s*\d+px;/);
  });

  it("keeps the Chrome-only sheet to spacing, so both browsers share one look", async () => {
    // scripts/build.mjs appends popup.chrome.css to Chrome's popup.css only.
    // It may tighten spacing to fit Chrome's 600 px cap without a scrollbar,
    // but never colours, fonts, radii, widths or visibility.
    const chromeCss = (await import("../../src/popup/popup.chrome.css?raw")).default;
    const rules = chromeCss.replace(/\/\*[\s\S]*?\*\//g, "");
    const properties = [...rules.matchAll(/^\s*([a-z-]+)\s*:/gm)].map((match) => match[1]);
    expect(properties.length).toBeGreaterThan(0);
    for (const property of properties) {
      expect(property).toMatch(/^(margin(-(top|bottom))?|padding(-(top|bottom))?|gap|height)$/);
    }
  });

  it("lets the property rows shrink instead of overflowing", () => {
    // One row per property: the label column is fixed and the select takes
    // the rest, so long option names ("Implement/Build Project") have room
    // and a narrower popup shrinks the select rather than overflowing.
    expect(css).toMatch(/\.field-grid\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/);
    expect(css).toMatch(/\.field-grid \.field\s*\{[^}]*grid-template-columns:\s*\d+px minmax\(0,\s*1fr\)/);
  });
});
