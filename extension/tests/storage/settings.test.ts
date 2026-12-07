import { beforeEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => {
  const store: Record<string, unknown> = {};
  return {
    store,
    local: {
      get: vi.fn(async (key: string) => (key in store ? { [key]: store[key] } : {})),
      set: vi.fn(async (items: Record<string, unknown>) => void Object.assign(store, items)),
    },
  };
});

vi.mock("../../src/compat/browser", () => ({ browser: { storage: { local: fake.local } } }));

const { backendUrlProblem, DEFAULT_SETTINGS, getSettings, isValidBackendUrl, saveSettings } =
  await import("../../src/storage/settings");

beforeEach(() => {
  for (const key of Object.keys(fake.store)) delete fake.store[key];
});

describe("backend URL rules", () => {
  it.each([
    "https://api.example.com",
    "https://api.example.com/second-brain",
    "https://203.0.113.7:8443",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://[::1]:3000",
  ])("accepts %s", (url) => {
    expect(backendUrlProblem(url)).toBeNull();
    expect(isValidBackendUrl(url)).toBe(true);
  });

  it.each([
    ["http://api.example.com", /HTTPS/],
    ["http://192.168.1.20:3000", /HTTPS/],
    ["ftp://api.example.com", /http/],
    ["javascript:alert(1)", /http/],
    ["not a url", /complete/],
    ["", /complete/],
    ["https://user:secret@api.example.com", /user name or password/],
    ["https://api.example.com/?token=1", /query/],
    ["https://api.example.com/#x", /query/],
  ])("rejects %s", (url, reason) => {
    expect(backendUrlProblem(url)).toMatch(reason);
    expect(isValidBackendUrl(url)).toBe(false);
  });
});

describe("stored settings", () => {
  it("defaults to the build's backend URL with no token", async () => {
    expect(await getSettings()).toEqual(DEFAULT_SETTINGS);
    expect(DEFAULT_SETTINGS).toEqual({ backendUrl: "http://localhost:3000", apiToken: "" });
  });

  it("saves the URL without a trailing slash and the token trimmed", async () => {
    await saveSettings({ backendUrl: "https://api.example.com/// ", apiToken: "  t0ken " });

    expect(fake.store.settings).toEqual({ backendUrl: "https://api.example.com", apiToken: "t0ken" });
    expect(await getSettings()).toEqual({ backendUrl: "https://api.example.com", apiToken: "t0ken" });
  });

  it("falls back to the default URL when the stored one is missing or not text", async () => {
    fake.store.settings = { backendUrl: 42, apiToken: "t" };

    expect(await getSettings()).toEqual({ backendUrl: "http://localhost:3000", apiToken: "t" });
  });
});
