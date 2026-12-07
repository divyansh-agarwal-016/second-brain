import { applyTheme, initialTheme, readCachedTheme, SYSTEM_DARK_QUERY } from "./theme";

/**
 * Loaded in <head>, before the page renders, so the right theme is there for
 * the first paint. Synchronous by design: it only reads the localStorage copy
 * of the user's choice. The page script then checks storage.local.
 */
let systemPrefersDark = false;
try {
  systemPrefersDark = matchMedia(SYSTEM_DARK_QUERY).matches;
} catch {
  // No media query support: light.
}
applyTheme(document.documentElement, initialTheme(readCachedTheme(() => localStorage), systemPrefersDark));
