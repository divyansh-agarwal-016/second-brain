import { DEFAULT_BACKEND_URL } from "@sbc/shared/constants";
import { browser } from "../compat/browser";

const SETTINGS_KEY = "settings";

export interface Settings {
  backendUrl: string;
  apiToken: string;
}

export const DEFAULT_SETTINGS: Settings = {
  backendUrl: DEFAULT_BACKEND_URL,
  apiToken: "",
};

export function normalizeBackendUrl(value: string): string {
  return value.trim().replace(/\/+$/, "");
}

export function isValidBackendUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      (url.protocol === "http:" || url.protocol === "https:") &&
      url.hostname.length > 0
    );
  } catch {
    return false;
  }
}

/**
 * A match pattern for the backend origin. The path is deliberately ignored;
 * host permissions are granted per origin.
 */
export function backendOriginPattern(backendUrl: string): string {
  const url = new URL(backendUrl);
  return `${url.origin}/*`;
}

export async function getSettings(): Promise<Settings> {
  const stored = await browser.storage.local.get(SETTINGS_KEY);
  const raw: unknown = stored[SETTINGS_KEY];

  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_SETTINGS };
  }

  const candidate = raw as Record<string, unknown>;
  const backendUrl =
    typeof candidate.backendUrl === "string" && candidate.backendUrl.trim()
      ? normalizeBackendUrl(candidate.backendUrl)
      : DEFAULT_SETTINGS.backendUrl;
  const apiToken =
    typeof candidate.apiToken === "string" ? candidate.apiToken : "";

  return { backendUrl, apiToken };
}

export async function saveSettings(settings: Settings): Promise<void> {
  await browser.storage.local.set({
    [SETTINGS_KEY]: {
      backendUrl: normalizeBackendUrl(settings.backendUrl),
      apiToken: settings.apiToken.trim(),
    },
  });
}
