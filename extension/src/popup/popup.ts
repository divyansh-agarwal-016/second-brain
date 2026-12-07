import { browser } from "../compat/browser";
import {
  requestActivePage,
  requestDuplicateCheck,
  requestNotionSchema,
  requestPageMetadata,
  requestSavePage,
  requestStatus,
} from "../compat/messaging";
import type {
  ActivePageResponse,
  NotionSchemaResult,
  PageMetadataResponse,
  StatusResponse,
} from "../messages";
import type { PageMetadata } from "../extractors/types";
import type { PageSite } from "../page/page-info";
import { getThemePreference, saveThemePreference } from "../storage/theme";
import {
  applyTheme,
  createThemeController,
  readCachedTheme,
  SYSTEM_DARK_QUERY,
  writeCachedTheme,
} from "../ui/theme";
import {
  getPreferences,
  resetPreferences,
  savePreference,
  type PreferenceField,
  type Preferences,
} from "../storage/preferences";
import { toErrorMessage } from "../utils/errors";
import {
  reviewValuesFromMetadata,
  validateReview,
  type ReviewField,
} from "./review-form";
import {
  buildSaveRequest,
  CHOICE_FIELDS,
  choiceOptionsFromSchema,
  createSaveController,
  defaultChoices,
  errorHint,
  mergeChoices,
  type ChoiceField,
  type ChoiceOptions,
  type ChoiceValues,
  type SaveFormField,
  type SaveState,
} from "./save-form";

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
const editDetailsButton = byId<HTMLButtonElement>("edit-details");
const detailsEditor = byId<HTMLDivElement>("details-editor");
const themeToggle = byId<HTMLButtonElement>("theme-toggle");
const activity = byId<HTMLDivElement>("activity");

const reviewForm = byId<HTMLFormElement>("review-form");
const titleInput = byId<HTMLInputElement>("field-title");
const titleError = byId<HTMLParagraphElement>("field-title-error");
const urlInput = byId<HTMLInputElement>("field-url");
const urlError = byId<HTMLParagraphElement>("field-url-error");
const typeSelect = byId<HTMLSelectElement>("field-type");
const typeHint = byId<HTMLParagraphElement>("field-type-hint");
const typeError = byId<HTMLParagraphElement>("field-type-error");
const statusSelect = byId<HTMLSelectElement>("field-status");
const statusError = byId<HTMLParagraphElement>("field-status-error");
const categorySelect = byId<HTMLSelectElement>("field-category");
const categoryError = byId<HTMLParagraphElement>("field-category-error");
const nextActionSelect = byId<HTMLSelectElement>("field-next-action");
const nextActionError = byId<HTMLParagraphElement>("field-next-action-error");
const whySavedInput = byId<HTMLTextAreaElement>("field-why-saved");
const whySavedError = byId<HTMLParagraphElement>("field-why-saved-error");
const optionsStatus = byId<HTMLParagraphElement>("options-status");
const reloadOptionsButton = byId<HTMLButtonElement>("reload-options");
const resetPreferencesButton = byId<HTMLButtonElement>("reset-preferences");
const preferencesStatus = byId<HTMLSpanElement>("preferences-status");
const saveButton = byId<HTMLButtonElement>("save-button");
const saveSpinner = byId<HTMLSpanElement>("save-spinner");
const saveLabel = byId<HTMLSpanElement>("save-label");
const saveResetButton = byId<HTMLButtonElement>("save-reset");
const saveResult = byId<HTMLDivElement>("save-result");
const saveMessage = byId<HTMLParagraphElement>("save-message");
const saveHint = byId<HTMLParagraphElement>("save-hint");
const openInNotion = byId<HTMLAnchorElement>("open-in-notion");
const duplicateWarning = byId<HTMLElement>("duplicate-warning");
const duplicateText = byId<HTMLParagraphElement>("duplicate-text");
const openExisting = byId<HTMLAnchorElement>("open-existing");
const saveAnywayButton = byId<HTMLButtonElement>("save-anyway");
const cancelDuplicateButton = byId<HTMLButtonElement>("cancel-duplicate");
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

// --- Theme ---

const pageStorage = () => localStorage;
const systemDark = matchMedia(SYSTEM_DARK_QUERY);

const themeController = createThemeController({
  load: getThemePreference,
  save: saveThemePreference,
  readCache: () => readCachedTheme(pageStorage),
  writeCache: (theme) => writeCachedTheme(pageStorage, theme),
  systemPrefersDark: () => systemDark.matches,
  watchSystem: (listener) => systemDark.addEventListener("change", listener),
  render: ({ theme, remembered }) => {
    applyTheme(document.documentElement, theme);
    const label = theme === "dark" ? "Switch to light theme" : "Switch to dark theme";
    themeToggle.setAttribute("aria-label", label);
    themeToggle.title = remembered ? label : `${label} (this choice could not be saved)`;
  },
});

themeToggle.addEventListener("click", () => {
  void themeController.toggle();
});

void themeController.start();

// --- Activity line under the header ---

type Activity = "page" | "status" | "options" | "save";
const busy = new Set<Activity>();

function setBusy(task: Activity, isBusy: boolean): void {
  if (isBusy) busy.add(task);
  else busy.delete(task);
  activity.dataset.busy = String(busy.size > 0);
}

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
  setBusy("page", false);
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
  pageUrl.title = page.url;
  pageUrl.hidden = false;

  if (page.supported && page.site) {
    siteBadge.textContent = SITE_LABELS[page.site];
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

// --- Notion choices (options come from the live schema via the backend) ---

const CHOICE_ELEMENTS: Record<ChoiceField, [HTMLSelectElement, HTMLElement]> = {
  type: [typeSelect, typeError],
  status: [statusSelect, statusError],
  category: [categorySelect, categoryError],
  nextAction: [nextActionSelect, nextActionError],
};

/** The extractor's suggestion for the page in the form. */
let suggestedType: string | null = null;
/** Live options, or null while loading or after a failure. */
let choiceOptions: ChoiceOptions | null = null;
let lastSchemaResult: NotionSchemaResult | null = null;
/** Remembered Type, Category and Next Action from storage.local. */
let preferences: Preferences = {};
let optionsRequest = 0;

function setPlaceholder(select: HTMLSelectElement, text: string): void {
  const option = document.createElement("option");
  option.value = "";
  option.textContent = text;
  select.replaceChildren(option);
  select.disabled = true;
}

function fillSelect(select: HTMLSelectElement, options: string[], value: string): void {
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = "Choose…";
  select.replaceChildren(
    placeholder,
    ...options.map((name) => {
      const option = document.createElement("option");
      option.value = name;
      option.textContent = name;
      return option;
    }),
  );
  select.value = value;
  select.disabled = false;
}

function readChoices(): ChoiceValues {
  return {
    type: typeSelect.value,
    status: statusSelect.value,
    category: categorySelect.value,
    nextAction: nextActionSelect.value,
  };
}

function updateTypeHint(): void {
  const remembered =
    choiceOptions && preferences.type && choiceOptions.type.includes(preferences.type)
      ? preferences.type
      : null;

  if (!choiceOptions) {
    typeHint.textContent = "";
  } else if (remembered) {
    typeHint.textContent =
      suggestedType && suggestedType !== remembered && choiceOptions.type.includes(suggestedType)
        ? `Your last choice. The page looks like a ${suggestedType}.`
        : "Your last choice.";
  } else if (suggestedType && choiceOptions.type.includes(suggestedType)) {
    typeHint.textContent = `Suggested from the page: ${suggestedType}.`;
  } else if (suggestedType) {
    typeHint.textContent = `The page looks like a ${suggestedType}, which is not a Type in Notion. Choose one.`;
  } else {
    typeHint.textContent = "No type was detected. Choose one.";
  }
}

/**
 * Shows the options. `kept` holds the user's choices to preserve where still
 * valid (when reloading options); with null the defaults apply (a new form).
 */
function renderChoices(kept: ChoiceValues | null): void {
  for (const { field } of CHOICE_FIELDS) {
    showChoiceError(field, undefined);
  }

  const result = lastSchemaResult;
  if (!result) {
    choiceOptions = null;
    for (const [select] of Object.values(CHOICE_ELEMENTS)) setPlaceholder(select, "Loading…");
    optionsStatus.textContent = "Loading options from Notion…";
    optionsStatus.dataset.state = "loading";
    reloadOptionsButton.hidden = true;
  } else {
    const options = result.ok ? choiceOptionsFromSchema(result.schema) : null;

    if (options?.ok) {
      const defaults = defaultChoices(options.options, suggestedType, preferences);
      const values = kept ? mergeChoices(kept, options.options, defaults) : defaults;
      choiceOptions = options.options;
      for (const { field } of CHOICE_FIELDS) {
        fillSelect(CHOICE_ELEMENTS[field][0], options.options[field], values[field]);
      }
      optionsStatus.textContent = "";
      delete optionsStatus.dataset.state;
      reloadOptionsButton.hidden = true;
    } else {
      choiceOptions = null;
      for (const [select] of Object.values(CHOICE_ELEMENTS)) setPlaceholder(select, "Unavailable");
      const message = !result.ok
        ? [result.error.message, errorHint(result.error.code, "reloadOptions")].filter(Boolean).join(" ")
        : options && !options.ok
          ? `The Content Library cannot be used for saving: ${options.problems.join(" ")}`
          : "";
      optionsStatus.textContent = `Could not load the Notion options. ${message}`;
      optionsStatus.dataset.state = "error";
      reloadOptionsButton.hidden = false;
    }
  }

  updateTypeHint();
  updateSaveButton();
}

async function loadOptions(keepChoices: boolean): Promise<void> {
  const request = ++optionsRequest;
  setBusy("options", true);
  // Read the user's choices before the dropdowns are cleared for loading.
  const kept = keepChoices && choiceOptions ? readChoices() : null;
  lastSchemaResult = null;
  renderChoices(null);

  // Preferences are read with the options, so defaults can use both.
  const [result, stored] = await Promise.all([requestNotionSchema(), getPreferences()]);
  if (request !== optionsRequest) {
    return; // A newer load started.
  }
  setBusy("options", false);
  preferences = stored;
  lastSchemaResult = result;
  renderChoices(kept);
}

function showChoiceError(field: ChoiceField, message: string | undefined): void {
  const [select, error] = CHOICE_ELEMENTS[field];
  error.textContent = message ?? "";
  error.hidden = !message;
  select.setAttribute("aria-invalid", message ? "true" : "false");
}

function showFormErrors(errors: Partial<Record<SaveFormField, string>>): void {
  // Title and URL are edited in the collapsible editor: open it to show why.
  if (errors.title || errors.url) {
    setEditorOpen(true);
  }
  showFieldError("title", errors.title);
  showFieldError("url", errors.url);
  for (const { field } of CHOICE_FIELDS) showChoiceError(field, errors[field]);
  whySavedError.textContent = errors.whySaved ?? "";
  whySavedError.hidden = !errors.whySaved;

  const firstInvalid = reviewForm.querySelector<HTMLElement>('[aria-invalid="true"]');
  firstInvalid?.focus();
}

// --- Saving ---

const saveController = createSaveController(
  requestSavePage,
  renderSaveState,
  requestDuplicateCheck,
);

function updateSaveButton(): void {
  const state = saveController.state;
  saveButton.disabled = reviewForm.hidden || !choiceOptions || !saveController.canSubmit();
  saveLabel.textContent =
    state.kind === "checking"
      ? "Checking…"
      : state.kind === "saving"
        ? "Saving…"
        : state.kind === "saved"
          ? "Saved"
          : "Save to Notion";
  saveSpinner.hidden = !(state.kind === "checking" || state.kind === "saving");
}

function setFormLocked(locked: boolean): void {
  for (const element of [titleInput, urlInput, whySavedInput]) element.readOnly = locked;
  for (const [select] of Object.values(CHOICE_ELEMENTS)) {
    select.disabled = locked || !choiceOptions;
  }
  reloadOptionsButton.disabled = locked;
  resetPreferencesButton.disabled = locked;
  retryButton.disabled = locked;
}

let lastSaveKind: SaveState["kind"] = "idle";

function renderSaveState(state: SaveState): void {
  const enteringDuplicate = state.kind === "duplicate" && lastSaveKind !== "duplicate";
  lastSaveKind = state.kind;

  // Locked during a duplicate warning too, so Save Anyway saves exactly the
  // details that were checked. Cancel unlocks the form for editing.
  setFormLocked(
    state.kind === "checking" || state.kind === "saving" || state.kind === "duplicate",
  );
  setBusy("save", state.kind === "checking" || state.kind === "saving");
  saveResetButton.hidden = !(state.kind === "saved" || state.kind === "uncertain");
  openInNotion.hidden = true;
  openInNotion.removeAttribute("href");
  duplicateWarning.hidden = state.kind !== "duplicate";
  openExisting.hidden = true;
  openExisting.removeAttribute("href");
  saveAnywayButton.disabled = state.kind !== "duplicate";
  saveHint.hidden = true;
  saveHint.textContent = "";

  switch (state.kind) {
    case "idle":
      saveResult.hidden = true;
      saveMessage.textContent = "";
      break;
    case "checking":
      saveResult.hidden = false;
      saveResult.dataset.state = "saving";
      saveMessage.textContent = "Checking whether this link is already in Notion…";
      break;
    case "duplicate":
      saveResult.hidden = true;
      saveMessage.textContent = "";
      duplicateText.textContent = state.existing.pageUrl
        ? `This resource already exists in your Content Library as “${state.existing.title}”.`
        : `This resource already exists in your Content Library as “${state.existing.title}”. Its Notion link could not be shown.`;
      // Only a validated notion.so / notion.site link is ever opened.
      if (state.existing.pageUrl) {
        openExisting.href = state.existing.pageUrl;
        openExisting.hidden = false;
      }
      if (enteringDuplicate) {
        // Focus the safe choice, never Save Anyway, so a stray Enter cannot
        // create a duplicate.
        duplicateWarning.scrollIntoView({ block: "nearest" });
        (state.existing.pageUrl ? openExisting : cancelDuplicateButton).focus();
      }
      break;
    case "saving":
      saveResult.hidden = false;
      saveResult.dataset.state = "saving";
      saveMessage.textContent = "Saving to Notion…";
      break;
    case "saved":
      saveResult.hidden = false;
      saveResult.dataset.state = "saved";
      saveMessage.textContent = "Saved to your Content Library.";
      if (state.pageUrl) {
        openInNotion.href = state.pageUrl;
        openInNotion.hidden = false;
      } else {
        saveHint.textContent = "The page was created, but its Notion link could not be shown.";
        saveHint.hidden = false;
      }
      break;
    case "error": {
      saveResult.hidden = false;
      saveResult.dataset.state = "error";
      saveMessage.textContent = `Not saved. ${state.message}`;
      const hint = errorHint(state.code);
      if (hint) {
        saveHint.textContent = hint;
        saveHint.hidden = false;
      }
      if (state.code === "UNKNOWN_OPTION") reloadOptionsButton.hidden = false;
      break;
    }
    case "uncertain":
      saveResult.hidden = false;
      saveResult.dataset.state = "uncertain";
      saveMessage.textContent = state.message;
      saveHint.textContent =
        "Saving is paused so the page is not added twice. After checking Notion, choose Enable saving again if it is missing.";
      saveHint.hidden = false;
      break;
  }

  if (!saveResult.hidden && state.kind !== "checking" && state.kind !== "saving") {
    saveResult.scrollIntoView({ block: "nearest" });
  }
  updateSaveButton();
}

// --- Title and URL: shown in the preview card, edited on request ---

function setEditorOpen(open: boolean): void {
  detailsEditor.hidden = !open;
  editDetailsButton.setAttribute("aria-expanded", String(open));
  editDetailsButton.textContent = open ? "Done" : "Edit";
  editDetailsButton.setAttribute(
    "aria-label",
    open ? "Done editing the title and URL" : "Edit title and URL",
  );
}

/** Keeps the preview card in step with the title and URL being saved. */
function syncPreview(): void {
  pageTitle.textContent = titleInput.value.trim() || "Untitled";
  pageUrl.textContent = urlInput.value.trim();
  pageUrl.title = urlInput.value.trim();
}

/** Fills the review form from extracted metadata. */
function showReviewForm(metadata: PageMetadata): void {
  const values = reviewValuesFromMetadata(metadata);

  titleInput.value = values.title;
  urlInput.value = values.url;
  whySavedInput.value = "";
  whySavedError.hidden = true;
  suggestedType = values.type;
  showFieldError("title", undefined);
  showFieldError("url", undefined);

  setDetail(publicationRow, publicationValue, metadata.publication);
  setDetail(descriptionRow, descriptionValue, metadata.description);

  // The card shows what will be saved; the inputs open with "Edit".
  syncPreview();
  setEditorOpen(false);
  editDetailsButton.hidden = false;
  reviewForm.hidden = false;
  renderChoices(null);
}

function hideMetadata(): void {
  reviewForm.hidden = true;
  editDetailsButton.hidden = true;
  setEditorOpen(false);
  suggestedType = null;
  updateSaveButton();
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
  setBusy("page", false);
  pageLoading.hidden = true;
  pageInfo.hidden = true;
  pageError.hidden = false;
  pageError.textContent = message;
}

function renderFailure(message: string): void {
  setBusy("status", false);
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
  setBusy("status", false);
  if (!response.ok) {
    renderFailure(response.error);
    return;
  }

  const { status } = response;
  loadingElement.hidden = true;
  statusList.hidden = false;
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

  // The address is shown when something needs attention; otherwise it is
  // available on hover, keeping the footer to one line.
  const healthy = status.permissionGranted && status.health && status.authenticated === true;
  backendUrlElement.textContent = healthy ? "" : status.backendUrl;
  statusList.title = status.backendUrl;
}

async function refresh(): Promise<void> {
  setBusy("page", true);
  setBusy("status", true);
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
  saveController.reset();
  preferencesStatus.textContent = "";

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
    const optionsTask = loadOptions(false);

    await Promise.all([pageTask, metadataTask, statusTask, optionsTask]);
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

// Save to Notion. The form is never submitted natively (that would reload
// the popup); the controller ignores clicks while saving or after a save.
reviewForm.addEventListener("submit", (event) => {
  event.preventDefault();

  if (!choiceOptions || !saveController.canSubmit()) {
    return;
  }

  const built = buildSaveRequest(
    {
      title: titleInput.value,
      url: urlInput.value,
      whySaved: whySavedInput.value,
      choices: readChoices(),
    },
    choiceOptions,
  );

  if (!built.ok) {
    showFormErrors(built.errors);
    return;
  }

  showFormErrors({});
  void saveController.submit(built.request);
});

for (const { field } of CHOICE_FIELDS) {
  CHOICE_ELEMENTS[field][0].addEventListener("change", () => showChoiceError(field, undefined));
}

// Remember Type, Category and Next Action when the user changes them. The
// change event fires only for the user's own choices, never when the popup
// fills the form, so restored values and defaults are not written back.
const REMEMBERED_FIELDS: ReadonlyArray<[PreferenceField, HTMLSelectElement]> = [
  ["type", typeSelect],
  ["category", categorySelect],
  ["nextAction", nextActionSelect],
];

for (const [field, select] of REMEMBERED_FIELDS) {
  select.addEventListener("change", () => {
    const value = select.value;
    if (value) {
      preferences = { ...preferences, [field]: value };
    } else {
      const { [field]: _forgotten, ...rest } = preferences;
      preferences = rest;
    }
    preferencesStatus.textContent = "";
    // A storage failure only means the choice is not remembered.
    void savePreference(field, value);
  });
}

resetPreferencesButton.addEventListener("click", () => {
  void (async () => {
    const cleared = await resetPreferences();
    preferences = {};
    // Back to the defaults: suggested Type, Later, empty Category and Next Action.
    if (lastSchemaResult) {
      renderChoices(null);
    }
    preferencesStatus.textContent = cleared
      ? "Preferences reset."
      : "Could not reset preferences in browser storage.";
  })();
});

whySavedInput.addEventListener("input", () => {
  whySavedError.hidden = true;
});

saveAnywayButton.addEventListener("click", () => {
  // saveAnyway() itself does nothing unless the duplicate warning is showing.
  void saveController.saveAnyway();
});

cancelDuplicateButton.addEventListener("click", () => {
  saveController.reset();
  // Back to editing: the URL is the likeliest thing to change.
  setEditorOpen(true);
  urlInput.focus();
});

saveResetButton.addEventListener("click", () => {
  saveController.reset();
});

reloadOptionsButton.addEventListener("click", () => {
  void loadOptions(true);
});

titleInput.addEventListener("input", () => {
  validateField("title");
  syncPreview();
});
urlInput.addEventListener("input", () => {
  validateField("url");
  syncPreview();
});

editDetailsButton.addEventListener("click", () => {
  const open = detailsEditor.hidden;
  setEditorOpen(open);
  if (open) titleInput.focus();
});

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
