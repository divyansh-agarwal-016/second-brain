import { browser } from "../compat/browser";
import {
  requestActivePage,
  requestPageMetadata,
  requestStatus,
} from "../compat/messaging";
import type {
  ActivePageResponse,
  PageMetadataResponse,
  StatusResponse,
} from "../messages";
import { SUGGESTED_TYPES, type PageMetadata } from "../extractors/types";
import type { PageSite } from "../page/page-info";
import { toErrorMessage } from "../utils/errors";
import {
  reviewValuesFromMetadata,
  validateReview,
  type ReviewField,
} from "./review-form";

function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) {
    throw new Error(`Missing popup element #${id}`);
  }
  return element as T;
}

const pageLoading = byId<HTMLParagraphElement>("page-loading");
const pageInfo = byId<HTMLDivElement>("page-info");
const pageTitle = byId<HTMLParagraphElement>("page-title");
const pageUrl = byId<HTMLParagraphElement>("page-url");
const pageNote = byId<HTMLParagraphElement>("page-note");
const pageExtracting = byId<HTMLParagraphElement>("page-extracting");
const pageWarning = byId<HTMLParagraphElement>("page-warning");
const pageError = byId<HTMLParagraphElement>("page-error");
const siteBadge = byId<HTMLElement>("site-badge");

const reviewForm = byId<HTMLFormElement>("review-form");
const titleInput = byId<HTMLInputElement>("field-title");
const titleError = byId<HTMLParagraphElement>("field-title-error");
const urlInput = byId<HTMLInputElement>("field-url");
const urlError = byId<HTMLParagraphElement>("field-url-error");
const typeSelect = byId<HTMLSelectElement>("field-type");
const typeHint = byId<HTMLParagraphElement>("field-type-hint");
const publicationRow = byId<HTMLDivElement>("detail-publication-row");
const publicationValue = byId<HTMLElement>("detail-publication");
const descriptionRow = byId<HTMLDivElement>("detail-description-row");
const descriptionValue = byId<HTMLElement>("detail-description");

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

const SITE_LABELS: Record<PageSite, string> = {
  youtube: "YouTube",
  medium: "Medium",
  substack: "Substack",
  generic: "Web page",
};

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

function renderPage(response: ActivePageResponse): void {
  pageLoading.hidden = true;
  pageError.hidden = true;
  pageError.textContent = "";

  if (!response.ok) {
    pageInfo.hidden = true;
    pageError.hidden = false;
    pageError.textContent = response.error.message;
    return;
  }

  const { page } = response;
  pageInfo.hidden = false;
  pageTitle.textContent = page.title;
  pageTitle.hidden = false;
  pageUrl.textContent = page.url;
  pageUrl.hidden = false;

  if (page.supported && page.site) {
    setBadge(
      siteBadge,
      SITE_LABELS[page.site],
      page.site === "generic" ? "neutral" : "ok",
    );
    siteBadge.hidden = false;
    pageNote.hidden = true;
    pageNote.textContent = "";
  } else {
    siteBadge.hidden = true;
    pageNote.hidden = false;
    pageNote.textContent =
      page.unsupportedReason ?? "This page cannot be saved.";
  }
}

type TextField = Exclude<ReviewField, "type">;

const TEXT_FIELDS: Record<TextField, [HTMLInputElement, HTMLElement]> = {
  title: [titleInput, titleError],
  url: [urlInput, urlError],
};

function populateTypeOptions(): void {
  for (const type of SUGGESTED_TYPES) {
    const option = document.createElement("option");
    option.value = type;
    option.textContent = type;
    typeSelect.append(option);
  }
}

function showFieldError(field: TextField, message: string | undefined): void {
  const [input, error] = TEXT_FIELDS[field];
  error.textContent = message ?? "";
  error.hidden = !message;
  input.setAttribute("aria-invalid", message ? "true" : "false");
}

/** Re-checks one edited field and shows or clears its message. */
function validateField(field: TextField): void {
  const { errors } = validateReview({
    title: titleInput.value,
    url: urlInput.value,
    type: typeSelect.value,
  });
  showFieldError(field, errors[field]);
}

function setDetail(row: HTMLElement, value: HTMLElement, text: string | null): void {
  value.textContent = text ?? "";
  row.hidden = !text;
}

/**
 * Fills the review form from extracted metadata. Edits stay in the popup
 * only; nothing is saved or remembered in this phase.
 */
function showReviewForm(metadata: PageMetadata): void {
  const values = reviewValuesFromMetadata(metadata);

  titleInput.value = values.title;
  urlInput.value = values.url;
  typeSelect.value = values.type ?? "";
  typeHint.textContent = values.type
    ? `Suggested from the page: ${values.type}.`
    : "No type was detected. Choose one if you know it.";
  showFieldError("title", undefined);
  showFieldError("url", undefined);

  setDetail(publicationRow, publicationValue, metadata.publication);
  setDetail(descriptionRow, descriptionValue, metadata.description);

  // The form's inputs replace the read-only title and URL lines.
  pageTitle.hidden = true;
  pageUrl.hidden = true;
  reviewForm.hidden = false;
}

function hideMetadata(): void {
  reviewForm.hidden = true;
  pageTitle.hidden = false;
  pageUrl.hidden = false;
  pageExtracting.hidden = true;
  pageWarning.hidden = true;
  pageWarning.textContent = "";
}

function showPageWarning(message: string): void {
  pageWarning.textContent = message;
  pageWarning.hidden = false;
}

/**
 * Shows the extracted details in the editable review form, plus any warning.
 * Only applies to pages Phase 2 accepted; otherwise the Phase 2 view stays.
 */
function renderMetadata(
  page: ActivePageResponse,
  response: PageMetadataResponse,
): void {
  pageExtracting.hidden = true;

  if (!page.ok || !page.page.supported) {
    return;
  }

  if (!response.ok) {
    showPageWarning(
      `Page details could not be extracted, so the tab's title and URL are shown. ${response.error.message}`,
    );
    return;
  }

  const { metadata, snapshotSource } = response;
  showReviewForm(metadata);

  const warnings = [
    metadata.warning,
    snapshotSource === "tab"
      ? "This page could not be read, so details come from the tab's title and URL only."
      : null,
  ].filter((message): message is string => Boolean(message));

  if (warnings.length > 0) {
    showPageWarning(warnings.join(" "));
  }
}

function renderPageError(message: string): void {
  pageLoading.hidden = true;
  pageInfo.hidden = true;
  pageError.hidden = false;
  pageError.textContent = message;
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

  pageLoading.hidden = false;
  pageInfo.hidden = true;
  pageError.hidden = true;
  siteBadge.hidden = true;
  pageNote.hidden = true;
  hideMetadata();

  retryButton.disabled = true;

  try {
    // The three requests run in parallel. The tab's title and URL appear
    // first; extracted details replace them when ready (extraction can wait
    // on the backend's oEmbed lookup).
    const pageTask = requestActivePage().then((pageResponse) => {
      renderPage(pageResponse);
      pageExtracting.hidden = !(pageResponse.ok && pageResponse.page.supported);
      return pageResponse;
    });
    const metadataTask = Promise.all([pageTask, requestPageMetadata()]).then(
      ([pageResponse, metadataResponse]) =>
        renderMetadata(pageResponse, metadataResponse),
    );
    const statusTask = requestStatus().then(render);

    await Promise.all([pageTask, metadataTask, statusTask]);
  } catch (error) {
    const message = toErrorMessage(error);
    render({ ok: false, error: `Could not refresh the popup: ${message}` });
    renderPageError(`Could not read the active page: ${message}`);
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

// The form has no submit action yet. Without this, pressing Enter in a field
// would submit the form and reload the popup, discarding the user's edits.
reviewForm.addEventListener("submit", (event) => {
  event.preventDefault();
});

titleInput.addEventListener("input", () => validateField("title"));
urlInput.addEventListener("input", () => validateField("url"));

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

populateTypeOptions();
void refresh();
