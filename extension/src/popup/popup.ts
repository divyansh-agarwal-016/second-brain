import { browser } from "../compat/browser";
import { requestStatus } from "../compat/messaging";
import type { StatusResponse } from "../messages";
import { toErrorMessage } from "../utils/errors";

function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) {
    throw new Error(`Missing popup element #${id}`);
  }
  return element as T;
}

const loadingElement = byId<HTMLParagraphElement>("loading");
const statusList = byId<HTMLDListElement>("status-list");
const backendStatus = byId<HTMLElement>("backend-status");
const tokenStatus = byId<HTMLElement>("token-status");
const backendUrlElement = byId<HTMLParagraphElement>("backend-url");
const detailsElement = byId<HTMLUListElement>("details");
const retryButton = byId<HTMLButtonElement>("retry");
const grantButton = byId<HTMLButtonElement>("grant");
const settingsButton = byId<HTMLButtonElement>("open-settings");

type BadgeState = "neutral" | "ok" | "warn" | "error";

let pendingOriginPattern: string | null = null;

function setBadge(
  element: HTMLElement,
  text: string,
  state: BadgeState,
): void {
  element.textContent = text;
  element.dataset.state = state;
}

function renderDetails(messages: string[]): void {
  detailsElement.replaceChildren();

  for (const message of messages) {
    const item = document.createElement("li");
    item.textContent = message;
    detailsElement.append(item);
  }

  detailsElement.hidden = messages.length === 0;
}

function renderFailure(message: string): void {
  loadingElement.hidden = true;
  statusList.hidden = false;
  backendUrlElement.textContent = "";
  pendingOriginPattern = null;

  setBadge(backendStatus, "Unknown", "error");
  setBadge(tokenStatus, "Unknown", "error");
  grantButton.hidden = true;
  renderDetails([message]);
}

function render(response: StatusResponse): void {
  if (!response.ok) {
    renderFailure(response.error);
    return;
  }

  const { status } = response;
  loadingElement.hidden = true;
  statusList.hidden = false;
  backendUrlElement.textContent = status.backendUrl;
  pendingOriginPattern = `${status.backendOrigin}/*`;

  if (!status.permissionGranted) {
    setBadge(backendStatus, "No host access", "error");
  } else if (status.health) {
    setBadge(backendStatus, `Connected · v${status.health.version}`, "ok");
  } else {
    setBadge(backendStatus, "Unreachable", "error");
  }

  if (!status.hasToken) {
    setBadge(tokenStatus, "Not set", "warn");
  } else if (status.authenticated === true) {
    setBadge(tokenStatus, "Valid", "ok");
  } else if (status.authenticated === false) {
    setBadge(tokenStatus, "Invalid", "error");
  } else {
    setBadge(tokenStatus, "Not checked", "warn");
  }

  grantButton.hidden = status.permissionGranted;

  const messages = [status.healthError, status.authError].filter(
    (message): message is string => Boolean(message),
  );
  renderDetails(messages);
}

async function refresh(): Promise<void> {
  loadingElement.hidden = false;
  statusList.hidden = true;
  backendUrlElement.textContent = "";
  detailsElement.hidden = true;
  grantButton.hidden = true;
  pendingOriginPattern = null;
  retryButton.disabled = true;

  try {
    render(await requestStatus());
  } finally {
    retryButton.disabled = false;
  }
}

async function requestHostAccess(pattern: string): Promise<void> {
  try {
    const granted = await browser.permissions.request({ origins: [pattern] });

    if (!granted) {
      renderFailure(
        "Host access was not granted. The popup cannot reach the backend without it.",
      );
      return;
    }

    await refresh();
  } catch (error) {
    renderFailure(`Could not request host access: ${toErrorMessage(error)}`);
  }
}

retryButton.addEventListener("click", () => {
  void refresh();
});

grantButton.addEventListener("click", () => {
  const pattern = pendingOriginPattern;

  if (!pattern) {
    renderFailure("Save a backend URL in Settings before granting host access.");
    return;
  }

  // Start the permission request before any await so browsers still see the
  // click as the user gesture that authorizes it.
  void requestHostAccess(pattern);
});

settingsButton.addEventListener("click", () => {
  void browser.runtime.openOptionsPage();
});

void refresh();
