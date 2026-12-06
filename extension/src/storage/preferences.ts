import { browser } from "../compat/browser";

/**
 * The user's last chosen Type, Category and Next Action, kept in this
 * browser's storage.local. Only these three option names are stored: never
 * Status, Why Saved?, the page title or URL, or any credential. Preferences
 * never leave the browser.
 *
 * They live under their own key, separate from the backend settings, so
 * resetting them cannot touch the backend URL or API token.
 */

export const PREFERENCES_KEY = "preferences";

export type PreferenceField = "type" | "category" | "nextAction";

export const PREFERENCE_FIELDS: readonly PreferenceField[] = ["type", "category", "nextAction"];

export type Preferences = Partial<Record<PreferenceField, string>>;

// Notion select option names are short; anything longer is not one.
const MAX_OPTION_LENGTH = 200;

/** Keeps only the three known fields, each a non-empty, plausible string. */
export function sanitizePreferences(raw: unknown): Preferences {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {};
  }

  const preferences: Preferences = {};
  for (const field of PREFERENCE_FIELDS) {
    const value = (raw as Record<string, unknown>)[field];
    if (typeof value === "string" && value.length > 0 && value.length <= MAX_OPTION_LENGTH) {
      preferences[field] = value;
    }
  }
  return preferences;
}

/** Never throws: unreadable storage means no preferences. */
export async function getPreferences(): Promise<Preferences> {
  try {
    const stored = await browser.storage.local.get(PREFERENCES_KEY);
    return sanitizePreferences(stored[PREFERENCES_KEY]);
  } catch {
    return {};
  }
}

/**
 * Writes run one at a time, in order. Each save reads, changes one field and
 * writes back, so overlapping saves would otherwise overwrite each other, and
 * a save still pending during a reset could bring a cleared preference back.
 */
let writeQueue: Promise<unknown> = Promise.resolve();

function queued<T>(write: () => Promise<T>): Promise<T> {
  const result = writeQueue.then(write, write);
  writeQueue = result.catch(() => undefined);
  return result;
}

/**
 * Remembers one choice; an empty value forgets it. Returns false if storage
 * failed, so the caller can carry on without the preference.
 */
export function savePreference(field: PreferenceField, value: string): Promise<boolean> {
  return queued(() => writePreference(field, value));
}

async function writePreference(field: PreferenceField, value: string): Promise<boolean> {
  try {
    const current = await getPreferences();
    const next: Preferences = { ...current };
    if (value && value.length <= MAX_OPTION_LENGTH) {
      next[field] = value;
    } else {
      delete next[field];
    }
    await browser.storage.local.set({ [PREFERENCES_KEY]: next });
    return true;
  } catch {
    return false;
  }
}

/** Forgets all three preferences. Other stored data is untouched. */
export function resetPreferences(): Promise<boolean> {
  return queued(async () => {
    try {
      await browser.storage.local.remove(PREFERENCES_KEY);
      return true;
    } catch {
      return false;
    }
  });
}
