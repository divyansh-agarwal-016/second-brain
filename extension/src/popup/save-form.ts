import type { CreatePageRequest } from "@sbc/shared";
import type {
  BackendErrorCode,
  DuplicateCheckResult,
  ExistingPage,
  NotionSchema,
  SavePageResult,
} from "../messages";
import type { Preferences } from "../storage/preferences";
import { validateReview } from "./review-form";

/**
 * Pure logic for saving from the popup: live Notion options, defaults, the
 * request, and the save state. No DOM access, so it can be unit-tested.
 * Option lists always come from the backend's live schema, never from code.
 */

export type ChoiceField = "type" | "status" | "category" | "nextAction";

export const CHOICE_FIELDS: ReadonlyArray<{ field: ChoiceField; property: string }> = [
  { field: "type", property: "Type" },
  { field: "status", property: "Status" },
  { field: "category", property: "Category" },
  { field: "nextAction", property: "Next Action" },
];

export type ChoiceValues = Record<ChoiceField, string>;
export type ChoiceOptions = Record<ChoiceField, string[]>;

const CHOICE_TYPES = new Set(["select", "status", "multi_select"]);
const WHY_SAVED_MAX = 2000;

/** Status preselected when the live schema has it. Nothing else is assumed. */
export const DEFAULT_STATUS = "Later";

export type OptionsResult =
  | { ok: true; options: ChoiceOptions }
  | { ok: false; problems: string[] };

/**
 * Reads each choice property's options from the live schema. Any missing,
 * non-choice or empty property makes saving impossible, and is explained.
 */
export function choiceOptionsFromSchema(schema: NotionSchema): OptionsResult {
  const options = {} as ChoiceOptions;
  const problems: string[] = [];

  for (const { field, property: name } of CHOICE_FIELDS) {
    const property = schema.properties.find((candidate) => candidate.name === name);

    if (!property) {
      problems.push(`The Content Library has no "${name}" property.`);
    } else if (!CHOICE_TYPES.has(property.type)) {
      problems.push(`"${name}" is a ${property.type} property, not a choice.`);
    } else if (!property.options || property.options.length === 0) {
      problems.push(`"${name}" has no options in Notion.`);
    } else {
      options[field] = property.options.map((option) => option.name);
    }
  }

  return problems.length > 0 ? { ok: false, problems } : { ok: true, options };
}

/**
 * Starting values, each used only if Notion currently has that option:
 * - Type: the remembered Type, else the extractor's suggestion, else empty.
 * - Status: "Later" (never remembered).
 * - Category and Next Action: the remembered choice, else empty.
 * An obsolete preference is ignored; nothing is substituted for it.
 */
export function defaultChoices(
  options: ChoiceOptions,
  suggestedType: string | null,
  preferences: Preferences = {},
): ChoiceValues {
  const valid = (value: string | null | undefined, list: string[]) =>
    value && list.includes(value) ? value : "";

  return {
    type: valid(preferences.type, options.type) || valid(suggestedType, options.type),
    status: valid(DEFAULT_STATUS, options.status),
    category: valid(preferences.category, options.category),
    nextAction: valid(preferences.nextAction, options.nextAction),
  };
}

/**
 * Keeps the user's choices across an options reload where they are still
 * valid, and falls back to the defaults otherwise.
 */
export function mergeChoices(
  current: Partial<ChoiceValues>,
  options: ChoiceOptions,
  defaults: ChoiceValues,
): ChoiceValues {
  const result = { ...defaults };
  for (const { field } of CHOICE_FIELDS) {
    const value = current[field];
    if (value && options[field].includes(value)) {
      result[field] = value;
    }
  }
  return result;
}

export interface SaveFormInput {
  title: string;
  url: string;
  whySaved: string;
  choices: ChoiceValues;
}

export type SaveFormField = "title" | "url" | "whySaved" | ChoiceField;

export type BuildResult =
  | { ok: true; request: CreatePageRequest }
  | { ok: false; errors: Partial<Record<SaveFormField, string>> };

const CHOICE_LABELS: Record<ChoiceField, string> = {
  type: "Type",
  status: "Status",
  category: "Category",
  nextAction: "Next Action",
};

/** Checks the form and builds the shared save request. Rating is never sent. */
export function buildSaveRequest(input: SaveFormInput, options: ChoiceOptions): BuildResult {
  const review = validateReview({ title: input.title, url: input.url, type: "" });
  const errors: Partial<Record<SaveFormField, string>> = {};

  if (review.errors.title) errors.title = review.errors.title;
  if (review.errors.url) errors.url = review.errors.url;

  for (const { field } of CHOICE_FIELDS) {
    const value = input.choices[field];
    if (!value) {
      errors[field] = `Choose a ${CHOICE_LABELS[field]}.`;
    } else if (!options[field].includes(value)) {
      errors[field] = `"${value}" is not a ${CHOICE_LABELS[field]} option in Notion.`;
    }
  }

  const whySaved = input.whySaved.trim();
  if (whySaved.length > WHY_SAVED_MAX) {
    errors.whySaved = `Keep this under ${WHY_SAVED_MAX} characters.`;
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    request: {
      title: review.values.title,
      url: review.values.url,
      type: input.choices.type,
      status: input.choices.status,
      category: input.choices.category,
      nextAction: input.choices.nextAction,
      ...(whySaved ? { whySaved } : {}),
    },
  };
}

/**
 * Only Notion page links are offered as "Open in Notion" or "Open Existing":
 * https, a notion.so or notion.site host on the default port, and no user
 * name or password (which could disguise where the link goes).
 */
export function safeNotionUrl(value: string): string | null {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    const isNotion =
      host === "notion.so" ||
      host.endsWith(".notion.so") ||
      host === "notion.site" ||
      host.endsWith(".notion.site");
    const plain = !url.port && !url.username && !url.password;
    return url.protocol === "https:" && isNotion && plain ? url.href : null;
  } catch {
    return null;
  }
}

/** An existing page, with its link only if it is safe to open. */
export interface DuplicateWarning {
  title: string;
  pageUrl: string | null;
}

export type SaveState =
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "duplicate"; existing: DuplicateWarning }
  | { kind: "saving" }
  | { kind: "saved"; pageUrl: string | null }
  | { kind: "error"; code: BackendErrorCode; message: string }
  | { kind: "uncertain"; message: string };

/**
 * Extra guidance shown after the backend's own message, naming the action
 * that retries what failed: Save to Notion after a save, Reload options after
 * the options failed to load (Save is disabled then). Null when the message
 * already says what to do: every NOT_CONFIGURED and UNAUTHORIZED message
 * points to Settings, and a save the backend could not receive already says
 * to check the Content Library before saving again.
 */
export function errorHint(
  code: BackendErrorCode,
  retry: "save" | "reloadOptions" = "save",
): string | null {
  const retryAction = retry === "save" ? "Save to Notion" : "Reload options";
  switch (code) {
    case "BACKEND_UNAVAILABLE":
      return retry === "save" ? null : `Then choose ${retryAction}.`;
    case "UNKNOWN_OPTION":
      return "The Notion options may have changed. Reload the options and choose again.";
    case "RATE_LIMITED":
      return `Wait a moment, then choose ${retryAction} again.`;
    case "NOTION_ERROR":
    case "UNEXPECTED_RESPONSE":
      return `Choose ${retryAction} to try again.`;
    default:
      return null;
  }
}

export interface SaveController {
  readonly state: SaveState;
  /**
   * True only when idle or after an error: false while checking or saving,
   * while a duplicate warning is shown, and after a confirmed or unconfirmed
   * save.
   */
  canSubmit(): boolean;
  /**
   * Checks for a duplicate (when a checker was given), then sends one save.
   * Ignored unless canSubmit() is true. Never sends allowDuplicate.
   */
  submit(request: CreatePageRequest): Promise<void>;
  /**
   * Saves the exact request the duplicate warning is about, with
   * allowDuplicate: true. Only works while that warning is shown, so only an
   * explicit Save Anyway choice can create a duplicate.
   */
  saveAnyway(): Promise<void>;
  /**
   * Back to idle, re-enabling saving after a save, an unconfirmed result, an
   * error or a duplicate warning (Cancel). Only ever called by a user action.
   * Does nothing while checking or saving.
   */
  reset(): void;
}

function duplicateWarning(page: ExistingPage): DuplicateWarning {
  return { title: page.title || "Untitled", pageUrl: safeNotionUrl(page.url) };
}

function describeFailure(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Save state machine:
 *   idle/error --submit--> checking --> duplicate | error | saving
 *   duplicate --saveAnyway--> saving (allowDuplicate: true)
 *   saving --> saved | error | uncertain | duplicate (added since the check)
 *   saved/uncertain/error/duplicate --reset--> idle
 * Without a checker, submit goes straight to saving.
 *
 * Never resends on its own. `uncertain` blocks saving until the user resets,
 * because the page may already exist. A failed duplicate check is an error,
 * never "no duplicate", and nothing is saved.
 */
export function createSaveController(
  send: (request: CreatePageRequest) => Promise<SavePageResult>,
  onChange: (state: SaveState) => void,
  checkDuplicate?: (url: string) => Promise<DuplicateCheckResult>,
): SaveController {
  let state: SaveState = { kind: "idle" };
  /** The request a duplicate warning is about; Save Anyway sends exactly it. */
  let pending: CreatePageRequest | null = null;

  /** `duplicateOf` is the request a duplicate warning is about. */
  const setState = (next: SaveState, duplicateOf: CreatePageRequest | null = null) => {
    pending = next.kind === "duplicate" ? duplicateOf : null;
    state = next;
    onChange(next);
  };

  const canSubmit = () => state.kind === "idle" || state.kind === "error";

  async function save(request: CreatePageRequest): Promise<void> {
    setState({ kind: "saving" });

    let result: SavePageResult;
    try {
      result = await send(request);
    } catch (error) {
      setState({
        kind: "uncertain",
        message: `The save could not be confirmed (${describeFailure(error)}). Check the Content Library in Notion before saving again.`,
      });
      return;
    }

    if (result.ok) {
      setState({ kind: "saved", pageUrl: safeNotionUrl(result.page.url) });
    } else if (result.uncertain) {
      setState({ kind: "uncertain", message: result.error.message });
    } else if (result.error.code === "DUPLICATE" && result.existingPage) {
      // The link was added since the check; the backend refused the save.
      const { allowDuplicate: _ignored, ...fields } = request;
      setState({ kind: "duplicate", existing: duplicateWarning(result.existingPage) }, fields);
    } else {
      setState({ kind: "error", code: result.error.code, message: result.error.message });
    }
  }

  return {
    get state() {
      return state;
    },
    canSubmit,
    async submit(request) {
      if (!canSubmit()) {
        return;
      }
      // Only saveAnyway may allow a duplicate.
      const { allowDuplicate: _ignored, ...fields } = request;

      if (checkDuplicate) {
        setState({ kind: "checking" });

        let check: DuplicateCheckResult;
        try {
          check = await checkDuplicate(fields.url);
        } catch (error) {
          check = { ok: false, error: { code: "UNEXPECTED_RESPONSE", message: describeFailure(error) } };
        }

        if (!check.ok) {
          setState({
            kind: "error",
            code: check.error.code,
            message: `Could not check whether this link is already in the Content Library, so nothing was saved. ${check.error.message}`,
          });
          return;
        }
        if (check.duplicate) {
          setState({ kind: "duplicate", existing: duplicateWarning(check.duplicate) }, fields);
          return;
        }
      }

      await save(fields);
    },
    async saveAnyway() {
      if (state.kind !== "duplicate" || !pending) {
        return;
      }
      await save({ ...pending, allowDuplicate: true });
    },
    reset() {
      if (state.kind !== "saving" && state.kind !== "checking" && state.kind !== "idle") {
        setState({ kind: "idle" });
      }
    },
  };
}
