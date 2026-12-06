import { browser } from "../compat/browser";
import {
  backendOriginPattern,
  getSettings,
  isValidBackendUrl,
  normalizeBackendUrl,
  saveSettings,
} from "../storage/settings";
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

  const backendUrl = normalizeBackendUrl(backendUrlInput.value);
  const apiToken = apiTokenInput.value.trim();

  if (!isValidBackendUrl(backendUrl)) {
    showMessage(
      "Enter a complete http:// or https:// backend URL, for example http://localhost:3000.",
      "error",
    );
    backendUrlInput.focus();
    return;
  }

  if (!apiToken) {
    showMessage("Enter the API token from backend/.env.", "error");
    apiTokenInput.focus();
    return;
  }

  let originPattern: string;
  try {
    originPattern = backendOriginPattern(backendUrl);
  } catch {
    showMessage("That backend URL could not be parsed.", "error");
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

form.addEventListener("submit", (event) => {
  event.preventDefault();
  void save();
});

void loadForm();
