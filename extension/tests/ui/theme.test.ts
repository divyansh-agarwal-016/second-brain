import { describe, expect, it, vi } from "vitest";
import {
  THEME_CACHE_KEY,
  createThemeController,
  readCachedTheme,
  writeCachedTheme,
  type ThemeDeps,
  type ThemeView,
} from "../../src/ui/theme";
import type { Theme } from "../../src/storage/theme-value";

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: vi.fn((key: string) => data.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => void data.set(key, value)),
    removeItem: vi.fn((key: string) => void data.delete(key)),
  };
}

function setup(options: {
  stored?: Theme | null;
  cached?: Theme | null;
  systemDark?: boolean;
  saveResult?: boolean;
  load?: () => Promise<Theme | null>;
}) {
  const views: ThemeView[] = [];
  let cache: Theme | null = options.cached ?? null;
  let systemDark = options.systemDark ?? false;
  let systemListener: (() => void) | null = null;
  const deps: ThemeDeps = {
    load: options.load ?? vi.fn(async () => options.stored ?? null),
    save: vi.fn(async () => options.saveResult ?? true),
    readCache: () => cache,
    writeCache: vi.fn((theme: Theme | null) => {
      cache = theme;
    }),
    systemPrefersDark: () => systemDark,
    watchSystem: (listener) => {
      systemListener = listener;
    },
    render: (view) => views.push(view),
  };
  return {
    deps,
    views,
    last: () => views.at(-1)!,
    cache: () => cache,
    setSystemDark(dark: boolean) {
      systemDark = dark;
      systemListener?.();
    },
  };
}

describe("theme controller: initial theme", () => {
  it.each([
    [true, "dark"],
    [false, "light"],
  ] as const)("follows the system (prefers dark: %s) when nothing was chosen", async (systemDark, theme) => {
    const t = setup({ systemDark });
    await createThemeController(t.deps).start();

    expect(t.last()).toEqual({ choice: null, theme, remembered: true });
  });

  it("restores a manual choice over the system theme", async () => {
    const t = setup({ stored: "light", systemDark: true });
    await createThemeController(t.deps).start();

    expect(t.last()).toMatchObject({ choice: "light", theme: "light" });
  });

  it("renders the cached choice before storage answers, avoiding a flash", async () => {
    let finish!: (theme: Theme | null) => void;
    const t = setup({ cached: "dark", systemDark: false, load: () => new Promise((r) => (finish = r)) });

    const started = createThemeController(t.deps).start();
    expect(t.views[0]).toMatchObject({ choice: "dark", theme: "dark" });

    finish("dark");
    await started;
    expect(t.last()).toMatchObject({ choice: "dark", theme: "dark" });
  });

  it("trusts storage.local over a stale cache and repairs the cache", async () => {
    const t = setup({ cached: "dark", stored: null, systemDark: false });
    await createThemeController(t.deps).start();

    expect(t.last()).toMatchObject({ choice: null, theme: "light" });
    expect(t.cache()).toBeNull();
  });

  it("falls back to the system theme when storage cannot be read", async () => {
    const t = setup({ systemDark: true, load: async () => null });
    await createThemeController(t.deps).start();

    expect(t.last()).toMatchObject({ choice: null, theme: "dark" });
  });

  it("follows system theme changes only while no theme was chosen", async () => {
    const t = setup({ systemDark: false });
    const controller = createThemeController(t.deps);
    await controller.start();

    t.setSystemDark(true);
    expect(t.last()).toMatchObject({ choice: null, theme: "dark" });

    await controller.toggle(); // dark -> light, now a manual choice
    t.setSystemDark(false);
    t.setSystemDark(true);
    expect(t.last()).toMatchObject({ choice: "light", theme: "light" });
  });
});

describe("theme controller: toggle", () => {
  it("switches to the opposite of what is shown and remembers it", async () => {
    const t = setup({ systemDark: true });
    const controller = createThemeController(t.deps);
    await controller.start();

    await controller.toggle();

    expect(t.last()).toEqual({ choice: "light", theme: "light", remembered: true });
    expect(t.deps.save).toHaveBeenCalledExactlyOnceWith("light");
    expect(t.cache()).toBe("light");

    await controller.toggle();
    expect(t.last()).toMatchObject({ choice: "dark", theme: "dark" });
  });

  it("still switches when storage fails, and says it will not be remembered", async () => {
    const t = setup({ systemDark: false, saveResult: false });
    const controller = createThemeController(t.deps);
    await controller.start();

    await controller.toggle();

    expect(t.last()).toEqual({ choice: "dark", theme: "dark", remembered: false });
  });

  it("is not undone by a slow storage read that finishes after a click", async () => {
    let finish!: (theme: Theme | null) => void;
    const t = setup({ systemDark: false, load: () => new Promise((r) => (finish = r)) });
    const controller = createThemeController(t.deps);

    const started = controller.start();
    await controller.toggle(); // light -> dark before storage answered
    finish("light");
    await started;

    expect(t.last()).toMatchObject({ choice: "dark", theme: "dark" });
  });
});

describe("theme cache (synchronous copy for the first paint)", () => {
  it("reads and writes only valid themes", () => {
    const storage = memoryStorage();

    writeCachedTheme(() => storage, "dark");
    expect(storage.data.get(THEME_CACHE_KEY)).toBe("dark");
    expect(readCachedTheme(() => storage)).toBe("dark");

    writeCachedTheme(() => storage, null);
    expect(storage.data.has(THEME_CACHE_KEY)).toBe(false);
    expect(readCachedTheme(() => storage)).toBeNull();

    storage.data.set(THEME_CACHE_KEY, "neon");
    expect(readCachedTheme(() => storage)).toBeNull();
  });

  it("never throws when page storage is unavailable", () => {
    const blocked = () => {
      throw new Error("SecurityError");
    };
    expect(readCachedTheme(blocked)).toBeNull();
    expect(() => writeCachedTheme(blocked, "dark")).not.toThrow();

    const failing = memoryStorage();
    failing.setItem.mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });
    expect(() => writeCachedTheme(() => failing, "light")).not.toThrow();
  });
});

describe("initialTheme", () => {
  it("uses the choice, or else the system preference", async () => {
    const { initialTheme } = await import("../../src/ui/theme");
    expect(initialTheme("light", true)).toBe("light");
    expect(initialTheme("dark", false)).toBe("dark");
    expect(initialTheme(null, true)).toBe("dark");
    expect(initialTheme(null, false)).toBe("light");
  });
});
