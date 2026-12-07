import { DEFAULT_BACKEND_URL } from "../config";
import { browser } from "../compat/browser";
import { normalizeBackendUrl } from "./backend-url";

const SETTINGS_KEY = "settings";

export interface Settings {
  backendUrl: string;
  apiToken: string;
}

export const DEFAULT_SETTINGS: Settings = {
  backendUrl: DEFAULT_BACKEND_URL,
  apiToken: "",
};

export {
  backendOriginPattern,
  backendUrlProblem,
  isValidBackendUrl,
  normalizeBackendUrl,
} from "./backend-url";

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
