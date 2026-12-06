import type { CreatePageRequest } from "@sbc/shared";
import type { BackendErrorCode, NotionSchema, SavePageResult } from "../messages";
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

/** Only Notion page links are offered as "Open in Notion". */
export function safeNotionUrl(value: string): string | null {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    const isNotion =
      host === "notion.so" ||
      host.endsWith(".notion.so") ||
      host === "notion.site" ||
      host.endsWith(".notion.site");
    return url.protocol === "https:" && isNotion ? url.href : null;
  } catch {
    return null;
  }
}

export type SaveState =
  | { kind: "idle" }
  | { kind: "saving" }
  | { kind: "saved"; pageUrl: string | null }
  | { kind: "error"; code: BackendErrorCode; message: string }
  | { kind: "uncertain"; message: string };

/** Extra guidance shown after the backend's own message. */
export function errorHint(code: BackendErrorCode): string | null {
  switch (code) {
    case "NOT_CONFIGURED":
    case "UNAUTHORIZED":
      return "Open Settings to check the backend URL and API token.";
    case "BACKEND_UNAVAILABLE":
      return "Start the backend, then try again.";
    case "UNKNOWN_OPTION":
      return "The Notion options may have changed. Reload the options and choose again.";
    case "RATE_LIMITED":
      return "Wait a moment, then try again.";
    default:
      return null;
  }
}

export interface SaveController {
  readonly state: SaveState;
  /** False while saving, after a confirmed save, and after an unconfirmed one. */
  canSubmit(): boolean;
  /** Sends one save. Ignored unless canSubmit() is true. */
  submit(request: CreatePageRequest): Promise<void>;
  /**
   * Back to idle, re-enabling saving after a save, an unconfirmed result or an
   * error. Only ever called by a user action. Does nothing while saving.
   */
  reset(): void;
}

/**
 * Save state machine:
 *   idle/error --submit--> saving --> saved | error | uncertain
 *   saved/uncertain/error --reset--> idle
 * Never resends on its own. `uncertain` blocks saving until the user resets,
 * because the page may already exist.
 */
export function createSaveController(
  send: (request: CreatePageRequest) => Promise<SavePageResult>,
  onChange: (state: SaveState) => void,
): SaveController {
  let state: SaveState = { kind: "idle" };

  const setState = (next: SaveState) => {
    state = next;
    onChange(next);
  };

  const canSubmit = () => state.kind === "idle" || state.kind === "error";

  return {
    get state() {
      return state;
    },
    canSubmit,
    async submit(request) {
      if (!canSubmit()) {
        return;
      }
      setState({ kind: "saving" });

      let result: SavePageResult;
      try {
        result = await send(request);
      } catch (error) {
        setState({
          kind: "uncertain",
          message: `The save could not be confirmed (${error instanceof Error ? error.message : String(error)}). Check the Content Library in Notion before saving again.`,
        });
        return;
      }

      if (result.ok) {
        setState({ kind: "saved", pageUrl: safeNotionUrl(result.page.url) });
      } else if (result.uncertain) {
        setState({ kind: "uncertain", message: result.error.message });
      } else {
        setState({ kind: "error", code: result.error.code, message: result.error.message });
      }
    },
    reset() {
      if (state.kind !== "saving" && state.kind !== "idle") {
        setState({ kind: "idle" });
      }
    },
  };
}
