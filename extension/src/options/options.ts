import { browser } from "../compat/browser";
import { DEFAULT_BACKEND_URL } from "../config";
import {
  backendOriginPattern,
  backendUrlProblem,
  getSettings,
  normalizeBackendUrl,
  saveSettings,
} from "../storage/settings";
import { getThemePreference, saveThemePreference } from "../storage/theme";
import {
  applyTheme,
  createThemeController,
  readCachedTheme,
  SYSTEM_DARK_QUERY,
  writeCachedTheme,
} from "../ui/theme";
import { toErrorMessage } from "../utils/errors";

function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) {
    throw new Error(`Missing options element #${id}`);
  }
  return element as T;
}

const form = byId<HTMLFormElement>("settings-form");
const backendUrlInput = byId<HTMLInputElement>("backend-url");
const apiTokenInput = byId<HTMLInputElement>("api-token");
const saveButton = byId<HTMLButtonElement>("save");
const messageElement = byId<HTMLParagraphElement>("message");
const defaultUrlElement = byId<HTMLElement>("default-backend-url");

defaultUrlElement.textContent = DEFAULT_BACKEND_URL;
backendUrlInput.placeholder = DEFAULT_BACKEND_URL;

// The theme chosen in the popup applies here too (no toggle on this page).
const systemDark = matchMedia(SYSTEM_DARK_QUERY);
void createThemeController({
  load: getThemePreference,
  save: saveThemePreference,
  readCache: () => readCachedTheme(() => localStorage),
  writeCache: (theme) => writeCachedTheme(() => localStorage, theme),
  systemPrefersDark: () => systemDark.matches,
  watchSystem: (listener) => systemDark.addEventListener("change", listener),
  render: ({ theme }) => applyTheme(document.documentElement, theme),
}).start();

function showMessage(text: string, state: "ok" | "error"): void {
  messageElement.textContent = text;
  messageElement.dataset.state = state;
  messageElement.hidden = false;
}

function clearMessage(): void {
  messageElement.hidden = true;
  messageElement.textContent = "";
  delete messageElement.dataset.state;
}

/** Marks the field a message is about, so assistive technology reports it. */
function markInvalid(input: HTMLInputElement | null): void {
  for (const field of [backendUrlInput, apiTokenInput]) {
    field.setAttribute("aria-invalid", String(field === input));
  }
}

function setBusy(busy: boolean): void {
  saveButton.disabled = busy;
  saveButton.textContent = busy ? "Saving…" : "Save settings";
}

async function loadForm(): Promise<void> {
  try {
    const settings = await getSettings();
    backendUrlInput.value = settings.backendUrl;
    apiTokenInput.value = settings.apiToken;
  } catch (error) {
    showMessage(`Could not load saved settings: ${toErrorMessage(error)}`, "error");
  }
}

async function save(): Promise<void> {
  clearMessage();
  markInvalid(null);

  const backendUrl = normalizeBackendUrl(backendUrlInput.value);
  const apiToken = apiTokenInput.value.trim();

  const problem = backendUrlProblem(backendUrl);
  if (problem) {
    showMessage(problem, "error");
    markInvalid(backendUrlInput);
    backendUrlInput.focus();
    return;
  }

  if (!apiToken) {
    showMessage("Enter the backend's API token (API_TOKEN in its environment).", "error");
    markInvalid(apiTokenInput);
    apiTokenInput.focus();
    return;
  }

  let originPattern: string;
  try {
    originPattern = backendOriginPattern(backendUrl);
  } catch {
    showMessage("That backend URL could not be parsed.", "error");
    markInvalid(backendUrlInput);
    return;
  }

  setBusy(true);

  try {
    const alreadyGranted = await browser.permissions.contains({
      origins: [originPattern],
    });

    if (!alreadyGranted) {
      const granted = await browser.permissions.request({
        origins: [originPattern],
      });

      if (!granted) {
        showMessage(
          `Host access to ${originPattern} was not granted, so the extension cannot call this backend.`,
          "error",
        );
        return;
      }
    }

    await saveSettings({ backendUrl, apiToken });
    backendUrlInput.value = backendUrl;
    apiTokenInput.value = apiToken;
    showMessage(
      "Settings saved. Open the extension popup to check the backend and token.",
      "ok",
    );
  } catch (error) {
    showMessage(`Could not save settings: ${toErrorMessage(error)}`, "error");
  } finally {
    setBusy(false);
  }
}

// Editing a field clears its error marker; the message stays until the next save.
for (const field of [backendUrlInput, apiTokenInput]) {
  field.addEventListener("input", () => field.setAttribute("aria-invalid", "false"));
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  void save();
});

void loadForm();
