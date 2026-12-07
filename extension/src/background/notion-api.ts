import {
  apiErrorSchema,
  createPageRequestSchema,
  createPageResponseSchema,
  duplicateCheckRequestSchema,
  duplicateCheckResponseSchema,
  ErrorCode,
  notionSchemaResponseSchema,
  SAVE_UNCONFIRMED_NOTE,
} from "@sbc/shared";
import type {
  BackendError,
  DuplicateCheckResult,
  NotionSchemaResult,
  SavePageResult,
} from "../messages";
import { backendUrlProblem } from "../storage/backend-url";
import type { Settings } from "../storage/settings";

/**
 * The extension's only route to Notion: the user's own backend, authenticated
 * with the backend API token. The Notion token never leaves the backend.
 */

// The backend may make two Notion requests (10 s timeout each) for the schema
// and three for a save; these leave room for that before the client gives up.
// A save also runs the duplicate query, so it allows for one more request.
const SCHEMA_TIMEOUT_MS = 25_000;
const DUPLICATE_CHECK_TIMEOUT_MS = 35_000;
const SAVE_TIMEOUT_MS = 55_000;

const UNCONFIRMED_SAVE_MESSAGE =
  "The save could not be confirmed. The page may or may not have been created: check the Content Library in Notion before saving again.";

type Endpoint = { ok: true; url: string } | { ok: false; error: BackendError };

function endpoint(settings: Settings, path: string): Endpoint {
  if (!settings.apiToken) {
    return {
      ok: false,
      error: {
        code: "NOT_CONFIGURED",
        message: "No API token is saved. Open Settings and add the backend API token.",
      },
    };
  }
  const problem = backendUrlProblem(settings.backendUrl);
  if (problem) {
    return {
      ok: false,
      error: { code: "NOT_CONFIGURED", message: `${problem} Check it in Settings.` },
    };
  }
  try {
    return { ok: true, url: new URL(`${settings.backendUrl}${path}`).href };
  } catch {
    return {
      ok: false,
      error: {
        code: "NOT_CONFIGURED",
        message: "The saved backend URL is invalid. Check it in Settings.",
      },
    };
  }
}

function isTimeout(error: unknown): boolean {
  const name = (error as { name?: unknown } | null)?.name;
  return name === "TimeoutError" || name === "AbortError";
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

/** Maps a backend error reply to a popup error. */
function backendError(status: number, body: unknown, backendUrl: string): BackendError {
  const parsed = apiErrorSchema.safeParse(body);

  if (status === 401 || (parsed.success && parsed.data.error.code === ErrorCode.UNAUTHORIZED)) {
    return {
      code: "UNAUTHORIZED",
      message: "The backend rejected the API token. Check the token in Settings.",
    };
  }

  if (!parsed.success) {
    return {
      code: "UNEXPECTED_RESPONSE",
      message: `The backend at ${backendUrl} returned an unexpected response (HTTP ${status}).`,
    };
  }

  const { code, message } = parsed.data.error;
  switch (code) {
    case ErrorCode.VALIDATION:
    case ErrorCode.UNKNOWN_OPTION:
    case ErrorCode.DUPLICATE:
    case ErrorCode.NOTION_ERROR:
    case ErrorCode.RATE_LIMITED:
      return { code, message };
    default:
      return {
        code: "UNEXPECTED_RESPONSE",
        message: `The backend reported an error (HTTP ${status}): ${message}`,
      };
  }
}

function unreachable(backendUrl: string, timedOut: boolean): BackendError {
  return {
    code: "BACKEND_UNAVAILABLE",
    message: timedOut
      ? `The backend at ${backendUrl} did not respond in time.`
      : `Could not reach the backend at ${backendUrl}. Make sure it is running.`,
  };
}

export async function requestNotionSchema(
  settings: Settings,
  fetchImpl: typeof fetch = fetch,
): Promise<NotionSchemaResult> {
  const target = endpoint(settings, "/api/notion/schema");
  if (!target.ok) {
    return target;
  }

  let response: Response;
  try {
    response = await fetchImpl(target.url, {
      headers: { "x-api-token": settings.apiToken },
      cache: "no-store",
      signal: AbortSignal.timeout(SCHEMA_TIMEOUT_MS),
    });
  } catch (error) {
    return { ok: false, error: unreachable(settings.backendUrl, isTimeout(error)) };
  }

  const body = await readJson(response);

  if (!response.ok) {
    return { ok: false, error: backendError(response.status, body, settings.backendUrl) };
  }

  const parsed = notionSchemaResponseSchema.safeParse(body);
  if (!parsed.success) {
    return {
      ok: false,
      error: {
        code: "UNEXPECTED_RESPONSE",
        message: "The backend returned Notion options in an unexpected format.",
      },
    };
  }

  return { ok: true, schema: parsed.data.schema };
}

/**
 * Asks the backend whether the link is already in the Content Library.
 * Read-only, so any failure is a definite error; it never reports "no
 * duplicate" unless the backend said so.
 */
export async function checkDuplicateUrl(
  settings: Settings,
  url: unknown,
  fetchImpl: typeof fetch = fetch,
): Promise<DuplicateCheckResult> {
  const request = duplicateCheckRequestSchema.safeParse({ url });
  if (!request.success) {
    return {
      ok: false,
      error: { code: "VALIDATION", message: "Check the URL: it must be a complete http:// or https:// address." },
    };
  }

  const target = endpoint(settings, "/api/check-duplicate");
  if (!target.ok) {
    return target;
  }

  let response: Response;
  try {
    response = await fetchImpl(target.url, {
      method: "POST",
      headers: { "x-api-token": settings.apiToken, "Content-Type": "application/json" },
      body: JSON.stringify(request.data),
      cache: "no-store",
      signal: AbortSignal.timeout(DUPLICATE_CHECK_TIMEOUT_MS),
    });
  } catch (error) {
    return { ok: false, error: unreachable(settings.backendUrl, isTimeout(error)) };
  }

  const body = await readJson(response);

  if (!response.ok) {
    return { ok: false, error: backendError(response.status, body, settings.backendUrl) };
  }

  const parsed = duplicateCheckResponseSchema.safeParse(body);
  if (!parsed.success) {
    return {
      ok: false,
      error: {
        code: "UNEXPECTED_RESPONSE",
        message: "The backend's duplicate check returned an unexpected response.",
      },
    };
  }

  return { ok: true, duplicate: parsed.data.isDuplicate ? parsed.data.page : null };
}

/**
 * Sends one save request. Never retries: a lost reply may mean the page was
 * created, so an unconfirmed outcome is reported as `uncertain` instead.
 */
export async function savePageToNotion(
  settings: Settings,
  page: unknown,
  fetchImpl: typeof fetch = fetch,
): Promise<SavePageResult> {
  // Same contract the backend enforces; catches a bad request before sending.
  const request = createPageRequestSchema.safeParse(page);
  if (!request.success) {
    const details = request.error.issues
      .map((issue) =>
        issue.code === "unrecognized_keys"
          ? `Unexpected field: ${issue.keys.join(", ")}.`
          : `${issue.path.join(".") || "page"}: ${issue.message}.`,
      )
      .join(" ");
    return {
      ok: false,
      uncertain: false,
      error: { code: "VALIDATION", message: `Check the page details. ${details}` },
    };
  }

  const target = endpoint(settings, "/api/pages");
  if (!target.ok) {
    return { ok: false, uncertain: false, error: target.error };
  }

  // allowDuplicate is sent only when true: only Save Anyway sets it.
  const { allowDuplicate, ...fields } = request.data;
  const payload = allowDuplicate ? { ...fields, allowDuplicate: true } : fields;

  let response: Response;
  try {
    response = await fetchImpl(target.url, {
      method: "POST",
      headers: { "x-api-token": settings.apiToken, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      cache: "no-store",
      signal: AbortSignal.timeout(SAVE_TIMEOUT_MS),
    });
  } catch (error) {
    if (isTimeout(error)) {
      // The backend may still be creating the page.
      return {
        ok: false,
        uncertain: true,
        error: { code: "BACKEND_UNAVAILABLE", message: UNCONFIRMED_SAVE_MESSAGE },
      };
    }
    return {
      ok: false,
      uncertain: false,
      error: {
        code: "BACKEND_UNAVAILABLE",
        message: `Could not reach the backend at ${settings.backendUrl}. Make sure it is running. If it was running, check the Content Library before saving again.`,
      },
    };
  }

  const body = await readJson(response);

  if (response.ok) {
    const parsed = createPageResponseSchema.safeParse(body);
    if (parsed.success) {
      return { ok: true, page: parsed.data.page };
    }
    // A 2xx the extension cannot read: the page was probably created.
    return {
      ok: false,
      uncertain: true,
      error: { code: "UNEXPECTED_RESPONSE", message: UNCONFIRMED_SAVE_MESSAGE },
    };
  }

  const error = backendError(response.status, body, settings.backendUrl);

  if (error.code === "DUPLICATE") {
    // Nothing was created: the link was already in the Content Library.
    const parsedError = apiErrorSchema.safeParse(body);
    const existingPage = parsedError.success ? parsedError.data.error.existingPage : undefined;
    return { ok: false, uncertain: false, error, ...(existingPage ? { existingPage } : {}) };
  }

  const uncertain =
    response.status === 504 ||
    (error.code === "NOTION_ERROR" && error.message.includes(SAVE_UNCONFIRMED_NOTE));

  return {
    ok: false,
    uncertain,
    error: uncertain ? { code: error.code, message: UNCONFIRMED_SAVE_MESSAGE } : error,
  };
}
