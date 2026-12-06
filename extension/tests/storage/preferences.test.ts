import { beforeEach, describe, expect, it, vi } from "vitest";

/** An in-memory storage.local, standing in for the browser's. */
const fake = vi.hoisted(() => {
  const store: Record<string, unknown> = {};
  const local = {
    get: vi.fn(async (key: string) => (key in store ? { [key]: structuredClone(store[key]) } : {})),
    set: vi.fn(async (items: Record<string, unknown>) => {
      Object.assign(store, structuredClone(items));
    }),
    remove: vi.fn(async (key: string) => {
      delete store[key];
    }),
  };
  return { store, local };
});

vi.mock("../../src/compat/browser", () => ({ browser: { storage: { local: fake.local } } }));

const {
  PREFERENCES_KEY,
  getPreferences,
  resetPreferences,
  sanitizePreferences,
  savePreference,
} = await import("../../src/storage/preferences");

const SETTINGS = { backendUrl: "http://localhost:3000", apiToken: "secret-api-token" };

beforeEach(() => {
  for (const key of Object.keys(fake.store)) delete fake.store[key];
  fake.store.settings = structuredClone(SETTINGS);
  fake.local.get.mockClear();
  fake.local.set.mockClear();
  fake.local.remove.mockClear();
});

describe("savePreference", () => {
  it.each([
    ["type", "Paper"],
    ["category", "Non-Tech"],
    ["nextAction", "Implement/Build Project"],
  ] as const)("remembers %s", async (field, value) => {
    expect(await savePreference(field, value)).toBe(true);

    expect(fake.store[PREFERENCES_KEY]).toEqual({ [field]: value });
    expect(await getPreferences()).toEqual({ [field]: value });
  });

  it("keeps the other preferences when one changes", async () => {
    await savePreference("type", "Blog");
    await savePreference("category", "Tech");
    await savePreference("type", "Video");

    expect(await getPreferences()).toEqual({ type: "Video", category: "Tech" });
  });

  it("forgets a preference when the choice is cleared", async () => {
    await savePreference("category", "Tech");
    await savePreference("category", "");

    expect(await getPreferences()).toEqual({});
  });

  it("writes only the preferences key, never the backend settings", async () => {
    await savePreference("type", "Blog");

    for (const [items] of fake.local.set.mock.calls) {
      expect(Object.keys(items)).toEqual([PREFERENCES_KEY]);
    }
    expect(fake.store.settings).toEqual(SETTINGS);
  });

  it("reports a storage failure instead of throwing", async () => {
    fake.local.set.mockRejectedValueOnce(new Error("QuotaExceededError"));

    expect(await savePreference("type", "Blog")).toBe(false);
  });
});

describe("getPreferences", () => {
  it("is empty when nothing was saved", async () => {
    expect(await getPreferences()).toEqual({});
  });

  it("returns no preferences when storage cannot be read", async () => {
    fake.local.get.mockRejectedValueOnce(new Error("Storage unavailable"));

    expect(await getPreferences()).toEqual({});
  });

  it("ignores corrupted stored data", async () => {
    fake.store[PREFERENCES_KEY] = "not an object";
    expect(await getPreferences()).toEqual({});

    fake.store[PREFERENCES_KEY] = ["Blog"];
    expect(await getPreferences()).toEqual({});
  });
});

describe("sanitizePreferences", () => {
  it("keeps only Type, Category and Next Action", () => {
    expect(
      sanitizePreferences({
        type: "Blog",
        category: "Tech",
        nextAction: "Read & Summarize",
        status: "Done",
        whySaved: "Because",
        title: "Some page",
        url: "https://example.com",
        apiToken: "secret",
        rating: "⭐",
      }),
    ).toEqual({ type: "Blog", category: "Tech", nextAction: "Read & Summarize" });
  });

  it("drops non-string, empty and implausibly long values", () => {
    expect(sanitizePreferences({ type: 3, category: "", nextAction: "x".repeat(201) })).toEqual({});
  });
});

describe("resetPreferences", () => {
  it("clears only the three preferences and leaves the backend settings", async () => {
    await savePreference("type", "Blog");
    await savePreference("category", "Tech");
    await savePreference("nextAction", "Read & Summarize");

    expect(await resetPreferences()).toBe(true);

    expect(await getPreferences()).toEqual({});
    expect(fake.local.remove).toHaveBeenCalledExactlyOnceWith(PREFERENCES_KEY);
    expect(fake.store.settings).toEqual(SETTINGS);
  });

  it("reports a storage failure instead of throwing", async () => {
    fake.local.remove.mockRejectedValueOnce(new Error("Storage unavailable"));

    expect(await resetPreferences()).toBe(false);
  });
});

describe("overlapping writes", () => {
  it("keeps every preference when changes overlap", async () => {
    await Promise.all([
      savePreference("type", "Paper"),
      savePreference("category", "Non-Tech"),
      savePreference("nextAction", "Notes in Obsidian"),
    ]);

    expect(await getPreferences()).toEqual({
      type: "Paper",
      category: "Non-Tech",
      nextAction: "Notes in Obsidian",
    });
  });

  it("does not let a pending save undo a reset", async () => {
    const pending = savePreference("type", "Paper");
    const reset = resetPreferences();
    await Promise.all([pending, reset]);

    expect(await getPreferences()).toEqual({});
  });

  it("keeps working after a failed write", async () => {
    fake.local.set.mockRejectedValueOnce(new Error("Storage unavailable"));

    const [failed, succeeded] = await Promise.all([
      savePreference("type", "Paper"),
      savePreference("category", "Tech"),
    ]);

    expect(failed).toBe(false);
    expect(succeeded).toBe(true);
    expect(await getPreferences()).toEqual({ category: "Tech" });
  });
});
