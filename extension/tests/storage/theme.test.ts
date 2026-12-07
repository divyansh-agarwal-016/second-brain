import { beforeEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => {
  const store: Record<string, unknown> = {};
  return {
    store,
    local: {
      get: vi.fn(async (key: string) => (key in store ? { [key]: store[key] } : {})),
      set: vi.fn(async (items: Record<string, unknown>) => void Object.assign(store, items)),
      remove: vi.fn(async (key: string) => void delete store[key]),
    },
  };
});

vi.mock("../../src/compat/browser", () => ({ browser: { storage: { local: fake.local } } }));

const { THEME_KEY, getThemePreference, saveThemePreference } = await import("../../src/storage/theme");
const { PREFERENCES_KEY, resetPreferences, savePreference, getPreferences } = await import(
  "../../src/storage/preferences"
);

beforeEach(() => {
  for (const key of Object.keys(fake.store)) delete fake.store[key];
  fake.local.get.mockClear();
  fake.local.set.mockClear();
});

describe("theme preference", () => {
  it("is null until the user chooses a theme, so the system theme applies", async () => {
    expect(await getThemePreference()).toBeNull();
  });

  it.each(["light", "dark"] as const)("remembers %s", async (theme) => {
    expect(await saveThemePreference(theme)).toBe(true);

    expect(fake.store[THEME_KEY]).toBe(theme);
    expect(await getThemePreference()).toBe(theme);
  });

  it("writes only its own key", async () => {
    fake.store.settings = { backendUrl: "http://localhost:3000", apiToken: "secret" };

    await saveThemePreference("dark");

    expect(fake.local.set).toHaveBeenCalledExactlyOnceWith({ [THEME_KEY]: "dark" });
    expect(fake.store.settings).toEqual({ backendUrl: "http://localhost:3000", apiToken: "secret" });
  });

  it.each([["sepia"], [""], [1], [{ theme: "dark" }], [null]])("ignores a stored %j", async (value) => {
    fake.store[THEME_KEY] = value;

    expect(await getThemePreference()).toBeNull();
  });

  it("treats unreadable storage as no choice", async () => {
    fake.local.get.mockRejectedValueOnce(new Error("Storage unavailable"));

    expect(await getThemePreference()).toBeNull();
  });

  it("reports a failed write instead of throwing", async () => {
    fake.local.set.mockRejectedValueOnce(new Error("QuotaExceededError"));

    expect(await saveThemePreference("light")).toBe(false);
  });
});

describe("Reset preferences and the theme", () => {
  it("clears Type, Category and Next Action but keeps the theme", async () => {
    await saveThemePreference("light");
    await savePreference("type", "Video");

    expect(await resetPreferences()).toBe(true);

    expect(await getPreferences()).toEqual({});
    expect(fake.store[PREFERENCES_KEY]).toBeUndefined();
    expect(await getThemePreference()).toBe("light");
  });

  it("keeps the theme apart from the content preferences", async () => {
    await saveThemePreference("dark");
    await savePreference("category", "Tech");

    expect(await getPreferences()).toEqual({ category: "Tech" });
    expect(THEME_KEY).not.toBe(PREFERENCES_KEY);
  });
});
