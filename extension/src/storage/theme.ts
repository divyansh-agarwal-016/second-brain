import { browser } from "../compat/browser";
import { isTheme, type Theme } from "./theme-value";

export { isTheme, type Theme };

/**
 * The popup's light or dark theme, when the user has chosen one with the
 * header toggle. No stored choice means "follow the operating system".
 *
 * Kept under its own key in this browser's storage.local, apart from the
 * content preferences, so Reset preferences never changes it.
 */

export const THEME_KEY = "theme";

/** Never throws: unreadable or unexpected data means no choice. */
export async function getThemePreference(): Promise<Theme | null> {
  try {
    const stored = await browser.storage.local.get(THEME_KEY);
    const value: unknown = stored[THEME_KEY];
    return isTheme(value) ? value : null;
  } catch {
    return null;
  }
}

/** Returns false if storage failed; the theme still applies until closed. */
export async function saveThemePreference(theme: Theme): Promise<boolean> {
  try {
    await browser.storage.local.set({ [THEME_KEY]: theme });
    return true;
  } catch {
    return false;
  }
}
