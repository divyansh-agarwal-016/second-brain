import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * Loads the real compatibility module and preferences module against a fake
 * Chrome (`chrome.*`) or Firefox (`browser.*`) namespace, each with its own
 * storage.local. Shows that preferences go to that browser's own storage.
 */

function fakeStorage() {
  const store: Record<string, unknown> = {};
  return {
    store,
    local: {
      get: vi.fn(async (key: string) => (key in store ? { [key]: store[key] } : {})),
      set: vi.fn(async (items: Record<string, unknown>) => void Object.assign(store, items)),
      remove: vi.fn(async (key: string) => void delete store[key]),
    },
  };
}

async function loadFor(globals: Record<string, unknown>) {
  vi.resetModules();
  for (const [name, value] of Object.entries(globals)) vi.stubGlobal(name, value);
  return import("../../src/storage/preferences");
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("preferences in Chrome and Firefox", () => {
  it("uses chrome.storage.local in Chrome", async () => {
    const chrome = fakeStorage();
    const { savePreference, getPreferences } = await loadFor({
      browser: undefined,
      chrome: { storage: { local: chrome.local } },
    });

    await savePreference("category", "Tech");

    expect(chrome.store.preferences).toEqual({ category: "Tech" });
    expect(await getPreferences()).toEqual({ category: "Tech" });
  });

  it("uses browser.storage.local in Firefox, even where chrome also exists", async () => {
    const firefox = fakeStorage();
    const chromeShim = fakeStorage();
    const { savePreference } = await loadFor({
      browser: { storage: { local: firefox.local } },
      chrome: { storage: { local: chromeShim.local } },
    });

    await savePreference("nextAction", "Watch & Summarize");

    expect(firefox.store.preferences).toEqual({ nextAction: "Watch & Summarize" });
    expect(chromeShim.local.set).not.toHaveBeenCalled();
  });

  it("keeps each browser's preferences separate", async () => {
    const chrome = fakeStorage();
    const firefox = fakeStorage();

    const inChrome = await loadFor({ browser: undefined, chrome: { storage: { local: chrome.local } } });
    await inChrome.savePreference("type", "Video");

    vi.unstubAllGlobals();
    const inFirefox = await loadFor({ browser: { storage: { local: firefox.local } }, chrome: undefined });
    await inFirefox.savePreference("type", "Paper");

    expect(chrome.store.preferences).toEqual({ type: "Video" });
    expect(firefox.store.preferences).toEqual({ type: "Paper" });
    expect(await inFirefox.getPreferences()).toEqual({ type: "Paper" });
  });
});
