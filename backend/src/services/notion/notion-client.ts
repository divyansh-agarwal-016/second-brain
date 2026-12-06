/**
 * Minimal Notion REST client: authenticated GET requests only.
 *
 * Written on fetch rather than @notionhq/client so the pinned API version is
 * explicit (the SDK defaults to an older one) and tests can inject a fake
 * fetch. Nothing here can create, update or delete Notion content.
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
  return {
    async get(path: string): Promise<unknown> {
      let response: Response;
      try {
        response = await fetchImpl(`${baseUrl}${path}`, {
          method: "GET",
          headers: {
            Authorization: `Bearer ${token}`,
            "Notion-Version": NOTION_VERSION,
            Accept: "application/json",
          },
          redirect: "error",
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
      } catch {
        throw new NotionRequestError("unavailable", "Could not reach the Notion API.");
      }

      let text: string;
      try {
        text = await response.text();
      } catch {
        throw new NotionRequestError("unavailable", "The Notion API response could not be read.");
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
    },
  };
}
