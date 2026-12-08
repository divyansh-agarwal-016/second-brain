// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  byId,
  createFakeBrowser,
  deferred,
  openSettings,
  resetEnvironment,
  setSystemDark,
  settle,
  submit,
  text,
  type,
  type FakeBrowser,
} from "./harness";

/** Behaviour of the real settings page (options.html + options.ts). */

let fake: FakeBrowser;

beforeEach(() => {
  fake = createFakeBrowser();
});
afterEach(resetEnvironment);

const urlInput = () => byId<HTMLInputElement>("backend-url");
const tokenInput = () => byId<HTMLInputElement>("api-token");
const saveButton = () => byId<HTMLButtonElement>("save");
const message = () => byId("message");

async function saveWith(url: string, token: string): Promise<void> {
  type("backend-url", url);
  type("api-token", token);
  submit("settings-form");
  await settle();
}

describe("settings: loading", () => {
  it("fills in the saved backend URL and token", async () => {
    fake.store.settings = { backendUrl: "https://api.example.com", apiToken: "saved-token" };
    await openSettings(fake);

    expect(urlInput().value).toBe("https://api.example.com");
    expect(tokenInput().value).toBe("saved-token");
    expect(message().hidden).toBe(true);
  });

  it("starts from the build's default backend and no token", async () => {
    await openSettings(fake);

    expect(urlInput().value).toBe("http://localhost:3000");
    expect(urlInput().placeholder).toBe("http://localhost:3000");
    expect(text("default-backend-url")).toBe("http://localhost:3000");
    expect(tokenInput().value).toBe("");
  });

  it("masks the token and never shows it as page text", async () => {
    fake.store.settings = { backendUrl: "https://api.example.com", apiToken: "very-secret-token" };
    await openSettings(fake);

    expect(tokenInput().type).toBe("password");
    expect(tokenInput().autocomplete).toBe("off");
    expect(document.body.textContent).not.toContain("very-secret-token");
  });

  it("reports settings that cannot be read", async () => {
    fake.storageFailures.get = true;
    await openSettings(fake);

    expect(message().hidden).toBe(false);
    expect(message().dataset.state).toBe("error");
    expect(text("message")).toMatch(/^Could not load saved settings: storage unavailable/);
  });
});

describe("settings: saving", () => {
  it("asks for host access to the backend's origin, then stores normalised settings", async () => {
    await openSettings(fake);
    await saveWith("  https://api.example.com/sbc/  ", "  new-token  ");

    expect(fake.permissions.requests).toEqual([["https://api.example.com/*"]]);
    expect(fake.store.settings).toEqual({ backendUrl: "https://api.example.com/sbc", apiToken: "new-token" });
    expect(urlInput().value).toBe("https://api.example.com/sbc");
    expect(tokenInput().value).toBe("new-token");
    expect(message().dataset.state).toBe("ok");
    expect(text("message")).toBe("Settings saved. Open the extension popup to check the backend and token.");
  });

  it("does not ask again for access it already has", async () => {
    fake.permissions.granted.add("https://api.example.com/*");
    await openSettings(fake);
    await saveWith("https://api.example.com", "token");

    expect(fake.permissions.requests).toEqual([]);
    expect(fake.store.settings).toEqual({ backendUrl: "https://api.example.com", apiToken: "token" });
  });

  it("shows that it is saving and cannot be submitted twice meanwhile", async () => {
    const answer = deferred<boolean>();
    fake.permissions.answer = () => answer.promise;
    await openSettings(fake);
    await saveWith("https://api.example.com", "token");

    expect(saveButton().disabled).toBe(true);
    expect(saveButton().textContent).toBe("Saving…");

    answer.resolve(true);
    await settle();
    expect(saveButton().disabled).toBe(false);
    expect(saveButton().textContent).toBe("Save settings");
    expect(fake.store.settings).toBeDefined();
  });

  it("keeps the old settings when host access is refused", async () => {
    fake.store.settings = { backendUrl: "http://localhost:3000", apiToken: "old-token" };
    fake.permissions.answer = false;
    await openSettings(fake);
    await saveWith("https://api.example.com", "new-token");

    expect(fake.store.settings).toEqual({ backendUrl: "http://localhost:3000", apiToken: "old-token" });
    expect(message().dataset.state).toBe("error");
    expect(text("message")).toBe(
      "Host access to https://api.example.com/* was not granted, so the extension cannot call this backend.",
    );
    expect(saveButton().disabled).toBe(false);
  });

  it("reports a storage failure", async () => {
    await openSettings(fake);
    fake.storageFailures.set = true;
    await saveWith("http://localhost:3000", "token");

    expect(text("message")).toBe("Could not save settings: storage is full");
  });

  it("leaves preferences and the theme alone", async () => {
    fake.store.preferences = { type: "Video" };
    fake.store.theme = "dark";
    await openSettings(fake);
    await saveWith("http://localhost:3000", "token");

    expect(fake.store.preferences).toEqual({ type: "Video" });
    expect(fake.store.theme).toBe("dark");
  });
});

describe("settings: invalid input", () => {
  it.each([
    ["not a url", "Enter a complete backend URL, for example https://api.example.com."],
    ["ftp://api.example.com", "The backend URL must start with https:// (or http:// for this computer)."],
    [
      "http://api.example.com",
      "Use HTTPS for a backend on another computer, so the API token is not sent unencrypted. Plain http:// is only allowed for localhost.",
    ],
    [
      "https://user:pass@api.example.com",
      "Remove the user name or password from the backend URL. The API token is entered separately.",
    ],
    ["https://api.example.com/?x=1", "Remove the query or # part from the backend URL."],
  ])("rejects %j, marks the field invalid (audit B10) and stores nothing", async (url, expected) => {
    await openSettings(fake);
    await saveWith(url, "token");

    expect(text("message")).toBe(expected);
    expect(message().dataset.state).toBe("error");
    expect(urlInput().getAttribute("aria-invalid")).toBe("true");
    expect(tokenInput().getAttribute("aria-invalid")).toBe("false");
    expect(document.activeElement).toBe(urlInput());
    expect(fake.permissions.requests).toEqual([]);
    expect(fake.store.settings).toBeUndefined();
  });

  it("requires a token and marks that field instead", async () => {
    await openSettings(fake);
    await saveWith("https://api.example.com", "   ");

    expect(text("message")).toBe("Enter the backend's API token (API_TOKEN in its environment).");
    expect(tokenInput().getAttribute("aria-invalid")).toBe("true");
    expect(urlInput().getAttribute("aria-invalid")).toBe("false");
    expect(document.activeElement).toBe(tokenInput());
    expect(fake.store.settings).toBeUndefined();
  });

  it("clears the marker when the field is edited and after a successful save", async () => {
    await openSettings(fake);
    await saveWith("http://api.example.com", "token");
    expect(urlInput().getAttribute("aria-invalid")).toBe("true");

    type("backend-url", "https://api.example.com");
    expect(urlInput().getAttribute("aria-invalid")).toBe("false");

    await saveWith("https://api.example.com", "token");
    expect(urlInput().getAttribute("aria-invalid")).toBe("false");
    expect(message().dataset.state).toBe("ok");
  });
});

describe("settings: theme", () => {
  const theme = () => document.documentElement.dataset.theme;

  it("uses the theme chosen in the popup", async () => {
    fake.store.theme = "dark";
    await openSettings(fake);

    expect(theme()).toBe("dark");
    expect(localStorage.getItem("sbc-theme")).toBe("dark");
  });

  it("follows the system when no theme is chosen", async () => {
    setSystemDark(true);
    await openSettings(fake);
    expect(theme()).toBe("dark");

    setSystemDark(false);
    expect(theme()).toBe("light");
  });
});

describe("settings: Notion template", () => {
  it("offers the Content Library template as a link that opens in a new tab", async () => {
    await openSettings(fake);
    const link = byId<HTMLAnchorElement>("template-link");

    expect(link.hidden).toBe(false);
    expect(link.textContent?.trim()).toBe("Get Notion Template");
    expect(link.getAttribute("href")).toBe(
      "https://wiggly-fruitadens-61f.notion.site/Content-Library-Template-42ebf3596d2d803789a1e2cf6235ac24?source=copy_link",
    );
    expect(link.target).toBe("_blank");
    expect(text("template-heading")).toBe("Your Notion Content Library");
  });
});
