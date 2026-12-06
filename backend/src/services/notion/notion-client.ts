/**
 * Minimal Notion REST client: authenticated GET and POST requests.
 *
 * Written on fetch rather than @notionhq/client so the pinned API version is
 * explicit (the SDK defaults to an older one) and tests can inject a fake
 * fetch. There is no PATCH or DELETE: the backend can read and create, never
 * update, archive or delete Notion content. Requests are never retried.
 */

export const NOTION_API_BASE = "https://api.notion.com/v1";

/**
 * Pinned deliberately. 2026-12-01 is the latest version as of December 2026;
 * its breaking changes (search/query property trimming, status filters,
 * markdown, person names, single-entry writes) do not affect database or
 * data-source retrieval or page creation under a data_source_id.
 */
export const NOTION_VERSION = "2026-12-01";

const REQUEST_TIMEOUT_MS = 10_000;
const MAX_RESPONSE_CHARS = 2_000_000;

export type NotionFailureKind =
  | "unauthorized"
  | "not_found"
  | "forbidden"
  | "invalid_request"
  | "rate_limited"
  | "timeout"
  | "unavailable"
  | "bad_response";

export class NotionRequestError extends Error {
  constructor(
    readonly kind: NotionFailureKind,
    message: string,
    /** Notion's error code, when it sent one. */
    readonly notionCode: string | null = null,
    readonly httpStatus: number | null = null,
    readonly retryAfterSeconds: number | null = null,
  ) {
    super(message);
    this.name = "NotionRequestError";
  }
}

export interface NotionClient {
  get(path: string): Promise<unknown>;
  post(path: string, body: unknown): Promise<unknown>;
}

export interface NotionClientOptions {
  token: string;
  fetchImpl?: typeof fetch;
  baseUrl?: string;
}

function kindForStatus(status: number, code: string | null): NotionFailureKind {
  if (status === 401) return "unauthorized";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status === 429 || status === 529 || code === "rate_limited") return "rate_limited";
  if (status >= 400 && status < 500) return "invalid_request";
  return "unavailable";
}

function readErrorBody(text: string): { code: string | null; message: string | null } {
  try {
    const body = JSON.parse(text) as { code?: unknown; message?: unknown };
    return {
      code: typeof body.code === "string" ? body.code : null,
      message: typeof body.message === "string" ? body.message.slice(0, 500) : null,
    };
  } catch {
    return { code: null, message: null };
  }
}

export function createNotionClient({
  token,
  fetchImpl = fetch,
  baseUrl = NOTION_API_BASE,
}: NotionClientOptions): NotionClient {
  async function send(method: "GET" | "POST", path: string, body?: unknown): Promise<unknown> {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
      "Notion-Version": NOTION_VERSION,
      Accept: "application/json",
    };
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
    }

    let response: Response;
    try {
      response = await fetchImpl(`${baseUrl}${path}`, {
        method,
        headers,
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        redirect: "error",
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      const timedOut = (error as { name?: unknown } | null)?.name === "TimeoutError";
      throw new NotionRequestError(
        timedOut ? "timeout" : "unavailable",
        timedOut ? "The Notion API did not respond in time." : "Could not reach the Notion API.",
      );
    }

    let text: string;
    try {
      text = await response.text();
    } catch (error) {
      const timedOut = (error as { name?: unknown } | null)?.name === "TimeoutError";
      throw new NotionRequestError(
        timedOut ? "timeout" : "unavailable",
        "The Notion API response could not be read.",
      );
    }

    if (!response.ok) {
      const { code, message } = readErrorBody(text);
      const retryAfter = Number(response.headers.get("retry-after"));
      throw new NotionRequestError(
        kindForStatus(response.status, code),
        message ?? `Notion returned HTTP ${response.status}.`,
        code,
        response.status,
        Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : null,
      );
    }

    if (text.length > MAX_RESPONSE_CHARS) {
      throw new NotionRequestError("bad_response", "The Notion API response was too large.");
    }

    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new NotionRequestError("bad_response", "The Notion API returned invalid JSON.");
    }
  }

  return {
    get: (path) => send("GET", path),
    post: (path, body) => send("POST", path, body),
  };
}
