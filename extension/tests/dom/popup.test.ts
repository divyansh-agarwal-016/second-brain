// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { NotionSchemaResult, SavePageResult } from "../../src/messages";
import { makeNotionSchema, selectProperty } from "../fixtures/notion";
import {
  ARTICLE_URL,
  NOTION_PAGE_URL,
  articleMetadata,
  articlePage,
  byId,
  choose,
  click,
  createFakeBrowser,
  deferred,
  healthyStatus,
  openPopup,
  optionsOf,
  resetEnvironment,
  sentOfType,
  setSystemDark,
  settle,
  submit,
  text,
  type,
  type FakeBrowser,
} from "./harness";

/**
 * Behaviour of the real popup (popup.html + popup.ts) against a fake browser
 * and background. These replace the scratch browser harness the audit used.
 */

let fake: FakeBrowser;

beforeEach(() => {
  fake = createFakeBrowser();
});
afterEach(resetEnvironment);

const button = (id: string) => byId<HTMLButtonElement>(id);
const isHidden = (id: string) => byId(id).hidden;

/** Opens the popup with the article ready and the two empty choices made. */
async function readyToSave(): Promise<void> {
  await openPopup(fake);
  choose("field-category", "Tech");
  choose("field-next-action", "Read & Summarize");
}

const SAVED_REQUEST = {
  title: "How X Works",
  url: ARTICLE_URL,
  type: "Blog",
  status: "Later",
  category: "Tech",
  nextAction: "Read & Summarize",
};

describe("popup: opening on a page", () => {
  it("shows loading states until the background answers", async () => {
    const page = deferred<unknown>();
    const schema = deferred<unknown>();
    fake.background.GET_ACTIVE_PAGE = () => page.promise;
    fake.background.GET_PAGE_METADATA = () => new Promise(() => {});
    fake.background.GET_NOTION_SCHEMA = () => schema.promise;
    fake.background.GET_STATUS = () => new Promise(() => {});

    await openPopup(fake);

    expect(isHidden("page-loading")).toBe(false);
    expect(isHidden("page-info")).toBe(true);
    expect(isHidden("loading")).toBe(false);
    expect(byId("activity").dataset.busy).toBe("true");
    expect(button("save-button").disabled).toBe(true);
    expect(button("retry").disabled).toBe(true);

    page.resolve(articlePage());
    await settle();
    // The tab's title appears first, while the page details are still read.
    expect(text("page-title")).toBe("How X works | Example Blog");
    expect(isHidden("page-extracting")).toBe(false);
    expect(isHidden("review-form")).toBe(true);
  });

  it("shows the extracted details, the live options and a healthy connection", async () => {
    await openPopup(fake);

    expect(text("page-title")).toBe("How X Works");
    expect(text("page-url")).toBe(ARTICLE_URL);
    expect(text("site-badge")).toBe("Web page");
    expect(text("detail-publication")).toBe("Example Blog");
    expect(text("detail-description")).toBe("A walk through X.");
    expect(isHidden("page-extracting")).toBe(true);
    expect(isHidden("page-warning")).toBe(true);
    expect(isHidden("review-form")).toBe(false);
    expect(isHidden("details-editor")).toBe(true);
    expect(byId<HTMLInputElement>("field-title").value).toBe("How X Works");
    expect(byId<HTMLInputElement>("field-url").value).toBe(ARTICLE_URL);

    expect(byId<HTMLSelectElement>("field-type").value).toBe("Blog");
    expect(byId<HTMLSelectElement>("field-status").value).toBe("Later");
    expect(byId<HTMLSelectElement>("field-category").value).toBe("");
    expect(text("field-type-hint")).toBe("Suggested from the page: Blog.");

    expect(text("backend-status")).toBe("Connected · v0.1.0");
    expect(text("token-status")).toBe("Valid");
    expect(text("backend-url")).toBe("");
    expect(isHidden("grant")).toBe(true);
    expect(byId("activity").dataset.busy).toBe("false");
    expect(button("save-button").disabled).toBe(false);
    expect(button("retry").disabled).toBe(false);
  });

  it("shows the extractor's warning with the details", async () => {
    fake.background.GET_PAGE_METADATA = () =>
      articleMetadata({ warning: "This looks like a bot-check page, not the page itself." });
    await openPopup(fake);

    expect(isHidden("page-warning")).toBe(false);
    expect(text("page-warning")).toBe("This looks like a bot-check page, not the page itself.");
  });

  it("says when details come from the tab only", async () => {
    fake.background.GET_PAGE_METADATA = () => ({ ...articleMetadata(), snapshotSource: "tab" });
    await openPopup(fake);

    expect(text("page-warning")).toMatch(/could not be read, so details come from the tab's title and URL only/);
    expect(isHidden("review-form")).toBe(false);
  });

  it("keeps the tab's details and explains when extraction failed", async () => {
    fake.background.GET_PAGE_METADATA = () => ({
      ok: false,
      error: { code: "EXTRACTION_FAILED", message: "Could not extract page details: boom" },
    });
    await openPopup(fake);

    expect(text("page-title")).toBe("How X works | Example Blog");
    expect(text("page-warning")).toMatch(/^Page details could not be extracted/);
    expect(isHidden("review-form")).toBe(true);
    expect(button("save-button").disabled).toBe(true);
  });

  it("does not render page text as HTML", async () => {
    fake.background.GET_PAGE_METADATA = () =>
      articleMetadata({ title: '<img src=x onerror="alert(1)">', description: "<b>bold</b>" });
    await openPopup(fake);

    expect(text("page-title")).toBe('<img src=x onerror="alert(1)">');
    expect(byId("page-title").querySelector("img")).toBeNull();
    expect(byId("detail-description").querySelector("b")).toBeNull();
  });
});

describe("popup: pages that cannot be saved", () => {
  it("explains an unsupported page and offers no form", async () => {
    const reason = "This is a browser page, not a website. Open a normal web page and try again.";
    fake.background.GET_ACTIVE_PAGE = () =>
      articlePage({ url: "chrome://extensions/", title: "Extensions", hostname: null, site: null, supported: false, unsupportedReason: reason });
    fake.background.GET_PAGE_METADATA = () => ({ ok: false, error: { code: "UNSUPPORTED_PAGE", message: reason } });
    await openPopup(fake);

    expect(text("page-note")).toBe(reason);
    expect(isHidden("site-badge")).toBe(true);
    expect(isHidden("page-extracting")).toBe(true);
    expect(isHidden("page-warning")).toBe(true);
    expect(isHidden("review-form")).toBe(true);
    expect(button("save-button").disabled).toBe(true);
  });

  it("reports a missing active tab", async () => {
    const error = { code: "NO_ACTIVE_TAB", message: "No active tab was found." };
    fake.background.GET_ACTIVE_PAGE = () => ({ ok: false, error });
    fake.background.GET_PAGE_METADATA = () => ({ ok: false, error });
    await openPopup(fake);

    expect(isHidden("page-info")).toBe(true);
    expect(text("page-error")).toBe("No active tab was found.");
  });

  it("reports a background script that does not answer", async () => {
    fake.background.GET_ACTIVE_PAGE = () => undefined;
    fake.background.GET_PAGE_METADATA = () => undefined;
    fake.background.GET_STATUS = () => undefined;
    await openPopup(fake);

    expect(text("page-error")).toMatch(/background script did not respond/);
    expect(text("backend-status")).toBe("Unknown");
    expect(text("details")).toMatch(/background script did not respond/);
  });
});

describe("popup: Notion options come from the live schema", () => {
  it("offers exactly the schema's options, and never Rating", async () => {
    fake.background.GET_NOTION_SCHEMA = (): NotionSchemaResult => ({
      ok: true,
      schema: makeNotionSchema({
        Type: selectProperty("Type", ["Video", "Blog", "Newsletter"]),
        Category: selectProperty("Category", ["Tech", "Non-Tech", "Health"]),
      }),
    });
    await openPopup(fake);

    expect(optionsOf("field-type")).toEqual(["", "Video", "Blog", "Newsletter"]);
    expect(optionsOf("field-category")).toEqual(["", "Tech", "Non-Tech", "Health"]);
    expect(optionsOf("field-status")).toEqual(["", "Later", "Current", "Done"]);
    expect(document.querySelector('select[name="rating"], #field-rating')).toBeNull();
  });

  it("says when the suggested type is not a Notion option", async () => {
    fake.background.GET_NOTION_SCHEMA = (): NotionSchemaResult => ({
      ok: true,
      schema: makeNotionSchema({ Type: selectProperty("Type", ["Video", "Book"]) }),
    });
    await openPopup(fake);

    expect(byId<HTMLSelectElement>("field-type").value).toBe("");
    expect(text("field-type-hint")).toBe("The page looks like a Blog, which is not a Type in Notion. Choose one.");
  });

  it("disables the form and offers Reload options when loading fails (audit B6)", async () => {
    fake.background.GET_NOTION_SCHEMA = (): NotionSchemaResult => ({
      ok: false,
      error: { code: "NOTION_ERROR", message: "Notion did not respond." },
    });
    await openPopup(fake);

    expect(text("options-status")).toBe(
      "Could not load the Notion options. Notion did not respond. Choose Reload options to try again.",
    );
    expect(text("options-status")).not.toMatch(/Save to Notion/);
    expect(byId("options-status").dataset.state).toBe("error");
    expect(isHidden("reload-options")).toBe(false);
    for (const id of ["field-type", "field-status", "field-category", "field-next-action"]) {
      expect(byId<HTMLSelectElement>(id).disabled).toBe(true);
      expect(optionsOf(id)).toEqual([""]);
    }
    expect(button("save-button").disabled).toBe(true);
  });

  it("does not repeat a bad-token message (audit B6)", async () => {
    fake.background.GET_NOTION_SCHEMA = (): NotionSchemaResult => ({
      ok: false,
      error: { code: "UNAUTHORIZED", message: "The backend rejected the API token. Check the token in Settings." },
    });
    await openPopup(fake);

    expect(text("options-status")).toBe(
      "Could not load the Notion options. The backend rejected the API token. Check the token in Settings.",
    );
  });

  it("recovers with Reload options, keeping the user's still-valid choices", async () => {
    await openPopup(fake);
    choose("field-type", "Video");
    choose("field-category", "Non-Tech");

    const reload = deferred<NotionSchemaResult>();
    fake.background.GET_NOTION_SCHEMA = () => reload.promise;
    click("reload-options");
    await settle();
    expect(text("options-status")).toBe("Loading options from Notion…");
    expect(button("save-button").disabled).toBe(true);

    reload.resolve({ ok: true, schema: makeNotionSchema() });
    await settle();
    expect(byId<HTMLSelectElement>("field-type").value).toBe("Video");
    expect(byId<HTMLSelectElement>("field-category").value).toBe("Non-Tech");
    expect(button("save-button").disabled).toBe(false);
    expect(isHidden("reload-options")).toBe(true);
  });

  it("refuses a Content Library missing a required property", async () => {
    fake.background.GET_NOTION_SCHEMA = (): NotionSchemaResult => ({
      ok: true,
      schema: makeNotionSchema({ Category: null }),
    });
    await openPopup(fake);

    expect(text("options-status")).toMatch(/^Could not load the Notion options\. The Content Library cannot be used for saving:/);
    expect(button("save-button").disabled).toBe(true);
  });
});

describe("popup: form validation", () => {
  it("requires every choice and focuses the first missing one, sending nothing", async () => {
    await openPopup(fake);
    choose("field-status", "");
    submit("review-form");
    await settle();

    expect(byId("field-status").getAttribute("aria-invalid")).toBe("true");
    expect(byId("field-category").getAttribute("aria-invalid")).toBe("true");
    expect(isHidden("field-category-error")).toBe(false);
    expect(document.activeElement).toBe(byId("field-status"));
    expect(sentOfType(fake, "CHECK_DUPLICATE")).toHaveLength(0);
    expect(sentOfType(fake, "SAVE_PAGE")).toHaveLength(0);

    choose("field-category", "Tech");
    expect(byId("field-category").getAttribute("aria-invalid")).toBe("false");
    expect(isHidden("field-category-error")).toBe(true);
  });

  it("opens the editor to show title and URL errors", async () => {
    await readyToSave();
    click("edit-details");
    expect(isHidden("details-editor")).toBe(false);
    expect(byId("edit-details").getAttribute("aria-expanded")).toBe("true");

    type("field-title", "   ");
    expect(text("field-title-error")).toBe("Enter a title.");
    expect(text("page-title")).toBe("Untitled");
    type("field-url", "javascript:alert(1)");
    expect(byId("field-url").getAttribute("aria-invalid")).toBe("true");

    click("edit-details");
    expect(isHidden("details-editor")).toBe(true);
    submit("review-form");
    await settle();

    expect(isHidden("details-editor")).toBe(false);
    expect(document.activeElement).toBe(byId("field-title"));
    expect(sentOfType(fake, "SAVE_PAGE")).toHaveLength(0);
  });

  it("keeps the preview in step with edits", async () => {
    await readyToSave();
    click("edit-details");
    type("field-title", "A better title");
    type("field-url", "https://blog.example.com/other");

    expect(text("page-title")).toBe("A better title");
    expect(text("page-url")).toBe("https://blog.example.com/other");
  });
});

describe("popup: saving", () => {
  it("checks for a duplicate, then saves exactly what the form shows", async () => {
    await readyToSave();
    type("field-why-saved", "  For the X project  ");
    submit("review-form");
    await settle();

    expect(sentOfType(fake, "CHECK_DUPLICATE")).toEqual([{ type: "CHECK_DUPLICATE", url: ARTICLE_URL }]);
    expect(sentOfType(fake, "SAVE_PAGE")).toEqual([
      {
        type: "SAVE_PAGE",
        page: { ...SAVED_REQUEST, whySaved: "For the X project" },
      },
    ]);
    expect(text("save-message")).toBe("Saved to your Content Library.");
    expect(byId("save-result").dataset.state).toBe("saved");
    const link = byId<HTMLAnchorElement>("open-in-notion");
    expect(link.hidden).toBe(false);
    expect(link.href).toBe(NOTION_PAGE_URL);
    expect(link.target).toBe("_blank");
    expect(link.rel).toBe("noopener noreferrer");
    expect(text("save-label")).toBe("Saved");
    expect(button("save-button").disabled).toBe(true);
    expect(isHidden("save-reset")).toBe(false);
  });

  it("locks every control while checking and saving, and sends one save however often Save is pressed", async () => {
    await readyToSave();
    const check = deferred<unknown>();
    const save = deferred<SavePageResult>();
    fake.background.CHECK_DUPLICATE = () => check.promise;
    fake.background.SAVE_PAGE = () => save.promise;

    submit("review-form");
    await settle();
    expect(text("save-label")).toBe("Checking…");
    expect(isHidden("save-spinner")).toBe(false);
    expect(button("save-button").disabled).toBe(true);
    expect(byId("activity").dataset.busy).toBe("true");

    check.resolve({ ok: true, duplicate: null });
    await settle();
    expect(text("save-label")).toBe("Saving…");
    expect(text("save-message")).toBe("Saving to Notion…");
    expect(button("save-button").disabled).toBe(true);
    for (const id of ["field-title", "field-url", "field-why-saved"]) {
      expect(byId<HTMLInputElement>(id).readOnly).toBe(true);
    }
    for (const id of ["field-type", "field-status", "field-category", "field-next-action"]) {
      expect(byId<HTMLSelectElement>(id).disabled).toBe(true);
    }
    for (const id of ["reload-options", "reset-preferences", "retry"]) {
      expect(button(id).disabled).toBe(true);
    }

    submit("review-form");
    submit("review-form");
    await settle();
    expect(sentOfType(fake, "SAVE_PAGE")).toHaveLength(1);

    save.resolve({ ok: true, page: { id: "page-1", url: NOTION_PAGE_URL } });
    await settle();
    expect(isHidden("save-spinner")).toBe(true);
    expect(byId<HTMLInputElement>("field-title").readOnly).toBe(false);
    expect(byId<HTMLSelectElement>("field-type").disabled).toBe(false);
    expect(button("retry").disabled).toBe(false);
    expect(byId("activity").dataset.busy).toBe("false");
  });

  it("enables saving again only when the user asks", async () => {
    await readyToSave();
    submit("review-form");
    await settle();
    expect(button("save-button").disabled).toBe(true);

    click("save-reset");
    await settle();
    expect(isHidden("save-result")).toBe(true);
    expect(button("save-button").disabled).toBe(false);
    expect(text("save-label")).toBe("Save to Notion");
  });

  it("notes when the saved page's link cannot be shown", async () => {
    fake.background.SAVE_PAGE = () => ({ ok: true, page: { id: "page-1", url: "https://evil.example/page" } });
    await readyToSave();
    submit("review-form");
    await settle();

    expect(text("save-message")).toBe("Saved to your Content Library.");
    expect(isHidden("open-in-notion")).toBe(true);
    expect(text("save-hint")).toBe("The page was created, but its Notion link could not be shown.");
  });
});

describe("popup: duplicate warnings", () => {
  const existing = { id: "page-0", url: NOTION_PAGE_URL, title: "How X Works (saved last week)" };

  beforeEach(() => {
    fake.background.CHECK_DUPLICATE = () => ({ ok: true, duplicate: existing });
  });

  it("warns instead of saving, with Open Existing focused", async () => {
    await readyToSave();
    submit("review-form");
    await settle();

    expect(isHidden("duplicate-warning")).toBe(false);
    expect(text("duplicate-text")).toBe(
      "This resource already exists in your Content Library as “How X Works (saved last week)”.",
    );
    const openExisting = byId<HTMLAnchorElement>("open-existing");
    expect(openExisting.hidden).toBe(false);
    expect(openExisting.href).toBe(NOTION_PAGE_URL);
    expect(openExisting.target).toBe("_blank");
    expect(openExisting.rel).toBe("noopener noreferrer");
    expect(document.activeElement).toBe(openExisting);
    expect(sentOfType(fake, "SAVE_PAGE")).toHaveLength(0);
    // Locked, so Save Anyway saves exactly what was checked.
    expect(byId<HTMLSelectElement>("field-category").disabled).toBe(true);
    expect(byId<HTMLInputElement>("field-title").readOnly).toBe(true);
    expect(button("save-button").disabled).toBe(true);
    expect(button("save-anyway").disabled).toBe(false);
  });

  it("never offers a link that is not a Notion page, and focuses Cancel instead", async () => {
    fake.background.CHECK_DUPLICATE = () => ({
      ok: true,
      duplicate: { ...existing, url: "https://user@www.notion.so:8443/x" },
    });
    await readyToSave();
    submit("review-form");
    await settle();

    expect(isHidden("open-existing")).toBe(true);
    expect(byId("open-existing").hasAttribute("href")).toBe(false);
    expect(text("duplicate-text")).toMatch(/Its Notion link could not be shown\.$/);
    expect(document.activeElement).toBe(byId("cancel-duplicate"));
  });

  it("Save Anyway saves the checked details with allowDuplicate", async () => {
    await readyToSave();
    submit("review-form");
    await settle();
    click("save-anyway");
    await settle();

    expect(sentOfType(fake, "SAVE_PAGE")).toEqual([
      { type: "SAVE_PAGE", page: { ...SAVED_REQUEST, allowDuplicate: true } },
    ]);
    expect(isHidden("duplicate-warning")).toBe(true);
    expect(text("save-message")).toBe("Saved to your Content Library.");
  });

  it("Cancel returns to editing with the URL focused", async () => {
    await readyToSave();
    submit("review-form");
    await settle();
    click("cancel-duplicate");
    await settle();

    expect(isHidden("duplicate-warning")).toBe(true);
    expect(isHidden("details-editor")).toBe(false);
    expect(document.activeElement).toBe(byId("field-url"));
    expect(byId<HTMLInputElement>("field-url").readOnly).toBe(false);
    expect(button("save-button").disabled).toBe(false);
    expect(button("save-anyway").disabled).toBe(true);
    expect(sentOfType(fake, "SAVE_PAGE")).toHaveLength(0);
  });

  it("shows the warning when the link was added between the check and the save", async () => {
    fake.background.CHECK_DUPLICATE = () => ({ ok: true, duplicate: null });
    fake.background.SAVE_PAGE = (): SavePageResult => ({
      ok: false,
      uncertain: false,
      error: { code: "DUPLICATE", message: "Already there." },
      existingPage: existing,
    });
    await readyToSave();
    submit("review-form");
    await settle();

    expect(isHidden("duplicate-warning")).toBe(false);
    expect(byId<HTMLAnchorElement>("open-existing").href).toBe(NOTION_PAGE_URL);
  });

  it("reports a failed duplicate check as an error, never as no duplicate", async () => {
    fake.background.CHECK_DUPLICATE = () => ({
      ok: false,
      error: { code: "BACKEND_UNAVAILABLE", message: "Could not reach the backend at http://localhost:3000. Make sure it is running." },
    });
    await readyToSave();
    submit("review-form");
    await settle();

    expect(sentOfType(fake, "SAVE_PAGE")).toHaveLength(0);
    expect(text("save-message")).toBe(
      "Not saved. Could not check whether this link is already in the Content Library, so nothing was saved. Could not reach the backend at http://localhost:3000. Make sure it is running.",
    );
    // The message already says what to do (audit B6: no repeated hint).
    expect(isHidden("save-hint")).toBe(true);
    expect(button("save-button").disabled).toBe(false);
  });
});

describe("popup: failed and unconfirmed saves", () => {
  it("explains a failed save and lets the user try again (audit B6 wording)", async () => {
    fake.background.SAVE_PAGE = (): SavePageResult => ({
      ok: false,
      uncertain: false,
      error: { code: "NOTION_ERROR", message: "Notion is unavailable." },
    });
    await readyToSave();
    submit("review-form");
    await settle();

    expect(byId("save-result").dataset.state).toBe("error");
    expect(text("save-message")).toBe("Not saved. Notion is unavailable.");
    expect(text("save-hint")).toBe("Choose Save to Notion to try again.");
    expect(button("save-button").disabled).toBe(false);
    expect(byId<HTMLInputElement>("field-title").readOnly).toBe(false);

    fake.background.SAVE_PAGE = () => ({ ok: true, page: { id: "page-1", url: NOTION_PAGE_URL } });
    submit("review-form");
    await settle();
    expect(text("save-message")).toBe("Saved to your Content Library.");
    expect(sentOfType(fake, "SAVE_PAGE")).toHaveLength(2);
  });

  it("offers Reload options after an option Notion no longer has", async () => {
    fake.background.SAVE_PAGE = (): SavePageResult => ({
      ok: false,
      uncertain: false,
      error: { code: "UNKNOWN_OPTION", message: 'Type "Blog" is not an option.' },
    });
    await readyToSave();
    submit("review-form");
    await settle();

    expect(isHidden("reload-options")).toBe(false);
    expect(text("save-hint")).toMatch(/Reload the options/);
  });

  it("pauses saving after an unconfirmed save and never resends on its own", async () => {
    const message =
      "The save could not be confirmed. The page may or may not have been created: check the Content Library in Notion before saving again.";
    fake.background.SAVE_PAGE = (): SavePageResult => ({
      ok: false,
      uncertain: true,
      error: { code: "BACKEND_UNAVAILABLE", message },
    });
    await readyToSave();
    submit("review-form");
    await settle();

    expect(byId("save-result").dataset.state).toBe("uncertain");
    expect(text("save-message")).toBe(message);
    expect(text("save-hint")).toMatch(/^Saving is paused so the page is not added twice/);
    expect(button("save-button").disabled).toBe(true);
    expect(isHidden("save-reset")).toBe(false);

    submit("review-form");
    await settle();
    expect(sentOfType(fake, "SAVE_PAGE")).toHaveLength(1);

    click("save-reset");
    await settle();
    expect(button("save-button").disabled).toBe(false);
  });

  it("treats a background that drops the save as unconfirmed", async () => {
    fake.background.SAVE_PAGE = () => {
      throw new Error("The message port closed before a response was received.");
    };
    await readyToSave();
    submit("review-form");
    await settle();

    expect(byId("save-result").dataset.state).toBe("uncertain");
    expect(text("save-message")).toMatch(/The save could not be confirmed/);
  });
});

describe("popup: connection status, retry and host access", () => {
  it("shows an unreachable backend and recovers with Retry", async () => {
    fake.background.GET_STATUS = () =>
      healthyStatus({ health: null, healthError: "Could not reach the backend at http://localhost:3000.", authenticated: null });
    await openPopup(fake);

    expect(text("backend-status")).toBe("Unreachable");
    expect(byId("backend-status").dataset.state).toBe("error");
    expect(text("token-status")).toBe("Not checked");
    expect(text("details")).toBe("Could not reach the backend at http://localhost:3000.");
    expect(text("backend-url")).toBe("http://localhost:3000");

    fake.background.GET_STATUS = () => healthyStatus();
    click("retry");
    await settle();

    expect(text("backend-status")).toBe("Connected · v0.1.0");
    expect(isHidden("details")).toBe(true);
    expect(sentOfType(fake, "GET_STATUS")).toHaveLength(2);
    expect(sentOfType(fake, "GET_NOTION_SCHEMA")).toHaveLength(2);
  });

  it("flags a missing or rejected token", async () => {
    fake.background.GET_STATUS = () => healthyStatus({ hasToken: false, authenticated: null });
    await openPopup(fake);
    expect(text("token-status")).toBe("Not set");

    fake.background.GET_STATUS = () =>
      healthyStatus({ authenticated: false, authError: "The backend rejected the API token." });
    click("retry");
    await settle();
    expect(text("token-status")).toBe("Invalid");
    expect(byId("token-status").dataset.state).toBe("error");
    expect(text("details")).toBe("The backend rejected the API token.");
  });

  it("asks for host access to the backend's origin and refreshes once granted", async () => {
    const origin = "https://api.example.com";
    fake.background.GET_STATUS = () =>
      healthyStatus({ backendUrl: origin, backendOrigin: origin, permissionGranted: false, health: null, authenticated: null });
    await openPopup(fake);

    expect(text("backend-status")).toBe("No host access");
    expect(isHidden("grant")).toBe(false);

    fake.background.GET_STATUS = () => healthyStatus({ backendUrl: origin, backendOrigin: origin });
    click("grant");
    await settle();

    expect(fake.permissions.requests).toEqual([[`${origin}/*`]]);
    expect(text("backend-status")).toBe("Connected · v0.1.0");
    expect(isHidden("grant")).toBe(true);
  });

  it("explains a refused host-access request", async () => {
    fake.background.GET_STATUS = () => healthyStatus({ permissionGranted: false, health: null });
    fake.permissions.answer = false;
    await openPopup(fake);
    click("grant");
    await settle();

    expect(text("details")).toBe("Host access was not granted. The popup cannot reach the backend without it.");
  });

  it("opens Settings", async () => {
    await openPopup(fake);
    click("open-settings");
    expect(fake.openOptionsPage).toHaveBeenCalledTimes(1);
  });
});

describe("popup: remembered choices", () => {
  it("remembers Type, Category and Next Action, never Status", async () => {
    await openPopup(fake);
    choose("field-type", "Video");
    choose("field-category", "Non-Tech");
    choose("field-next-action", "Watch & Summarize");
    choose("field-status", "Done");
    await settle();

    expect(fake.store.preferences).toEqual({ type: "Video", category: "Non-Tech", nextAction: "Watch & Summarize" });

    await openPopup(fake);
    expect(byId<HTMLSelectElement>("field-type").value).toBe("Video");
    expect(byId<HTMLSelectElement>("field-category").value).toBe("Non-Tech");
    expect(byId<HTMLSelectElement>("field-next-action").value).toBe("Watch & Summarize");
    expect(byId<HTMLSelectElement>("field-status").value).toBe("Later");
    expect(text("field-type-hint")).toBe("Your last choice. The page looks like a Blog.");
  });

  it("Reset preferences returns to the defaults and keeps the theme and settings", async () => {
    fake.store.preferences = { type: "Video", category: "Tech" };
    fake.store.theme = "dark";
    fake.store.settings = { backendUrl: "https://api.example.com", apiToken: "secret-token" };
    await openPopup(fake);
    expect(byId<HTMLSelectElement>("field-type").value).toBe("Video");

    click("reset-preferences");
    await settle();

    expect(text("preferences-status")).toBe("Preferences reset.");
    expect(byId<HTMLSelectElement>("field-type").value).toBe("Blog");
    expect(byId<HTMLSelectElement>("field-category").value).toBe("");
    expect(fake.store.preferences).toBeUndefined();
    expect(fake.store.theme).toBe("dark");
    expect(fake.store.settings).toEqual({ backendUrl: "https://api.example.com", apiToken: "secret-token" });
  });

  it("says so when preferences cannot be reset", async () => {
    await openPopup(fake);
    fake.storageFailures.remove = true;
    click("reset-preferences");
    await settle();

    expect(text("preferences-status")).toBe("Could not reset preferences in browser storage.");
  });
});

describe("popup: theme", () => {
  const theme = () => document.documentElement.dataset.theme;

  it("follows the system when nothing is chosen", async () => {
    setSystemDark(true);
    await openPopup(fake);
    expect(theme()).toBe("dark");
    expect(byId("theme-toggle").getAttribute("aria-label")).toBe("Switch to light theme");

    setSystemDark(false);
    expect(theme()).toBe("light");
  });

  it("toggles, remembers the choice and stops following the system", async () => {
    await openPopup(fake);
    expect(theme()).toBe("light");

    click("theme-toggle");
    await settle();
    expect(theme()).toBe("dark");
    expect(fake.store.theme).toBe("dark");
    expect(localStorage.getItem("sbc-theme")).toBe("dark");
    expect(byId("theme-toggle").getAttribute("aria-label")).toBe("Switch to light theme");

    setSystemDark(false);
    expect(theme()).toBe("dark");

    await openPopup(fake);
    expect(theme()).toBe("dark");
  });

  it("applies the stored choice over a stale cached copy", async () => {
    fake.store.theme = "light";
    await openPopup(fake, { cachedTheme: "dark" });

    expect(theme()).toBe("light");
    expect(localStorage.getItem("sbc-theme")).toBe("light");
  });

  it("still switches, and says so, when the choice cannot be stored", async () => {
    await openPopup(fake);
    fake.storageFailures.set = true;
    click("theme-toggle");
    await settle();

    expect(theme()).toBe("dark");
    expect(byId("theme-toggle").title).toBe("Switch to light theme (this choice could not be saved)");
  });
});
