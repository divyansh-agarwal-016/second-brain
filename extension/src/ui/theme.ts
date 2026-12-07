import { isTheme, type Theme } from "../storage/theme-value";

/**
 * Light and dark theme for the extension's pages.
 *
 * storage.local (see storage/theme.ts) is the record of the user's choice.
 * Reading it is asynchronous, so a copy is kept in the page's localStorage,
 * which theme-init.js reads synchronously in <head> to set the theme before
 * the first paint. Without a choice, the system's prefers-color-scheme is
 * used, and followed if it changes while the page is open.
 */

export const THEME_CACHE_KEY = "sbc-theme";

type PageStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** Never throws: localStorage can be disabled or full. */
export function readCachedTheme(storage: () => PageStorage): Theme | null {
  try {
    const value = storage().getItem(THEME_CACHE_KEY);
    return isTheme(value) ? value : null;
  } catch {
    return null;
  }
}

export function writeCachedTheme(storage: () => PageStorage, theme: Theme | null): void {
  try {
    if (theme) {
      storage().setItem(THEME_CACHE_KEY, theme);
    } else {
      storage().removeItem(THEME_CACHE_KEY);
    }
  } catch {
    // The theme still applies; only the first paint of the next popup may differ.
  }
}

/** What to show: the manual choice (or null for "system") and the result. */
export interface ThemeView {
  choice: Theme | null;
  theme: Theme;
  /** False if the last manual choice could not be stored. */
  remembered: boolean;
}

export interface ThemeDeps {
  load(): Promise<Theme | null>;
  save(theme: Theme): Promise<boolean>;
  readCache(): Theme | null;
  writeCache(theme: Theme | null): void;
  systemPrefersDark(): boolean;
  watchSystem(listener: () => void): void;
  render(view: ThemeView): void;
}

export interface ThemeController {
  start(): Promise<void>;
  toggle(): Promise<void>;
}

export function createThemeController(deps: ThemeDeps): ThemeController {
  let choice: Theme | null = deps.readCache();
  let remembered = true;
  /** Set by a click, so a slower storage read cannot undo it. */
  let chosenHere = false;

  const current = (): Theme => initialTheme(choice, deps.systemPrefersDark());
  const render = () => deps.render({ choice, theme: current(), remembered });

  return {
    async start() {
      render();
      deps.watchSystem(() => {
        if (choice === null) render();
      });

      const stored = await deps.load();
      if (chosenHere) {
        return;
      }
      if (stored !== choice) {
        choice = stored;
        deps.writeCache(stored);
        render();
      }
    },
    async toggle() {
      chosenHere = true;
      choice = current() === "dark" ? "light" : "dark";
      deps.writeCache(choice);
      remembered = true;
      render();

      const saved = await deps.save(choice);
      if (!saved) {
        remembered = false;
        render();
      }
    },
  };
}

export const SYSTEM_DARK_QUERY = "(prefers-color-scheme: dark)";

/** The theme to show: the user's choice, or else the system's. */
export function initialTheme(choice: Theme | null, systemPrefersDark: boolean): Theme {
  return choice ?? (systemPrefersDark ? "dark" : "light");
}

/** Selects the palette in theme.css. */
export function applyTheme(root: HTMLElement, theme: Theme): void {
  root.dataset.theme = theme;
}
