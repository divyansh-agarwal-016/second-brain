import type {
  CreatePageRequest,
  ExistingPage,
  HealthResponse,
  NotionSchemaResponse,
} from "@sbc/shared";
import type { PageMetadata } from "./extractors/types";
import type { PageInfo } from "./page/page-info";

export const GET_STATUS = "GET_STATUS" as const;
export const GET_ACTIVE_PAGE = "GET_ACTIVE_PAGE" as const;
export const GET_PAGE_METADATA = "GET_PAGE_METADATA" as const;
export const GET_NOTION_SCHEMA = "GET_NOTION_SCHEMA" as const;
export const SAVE_PAGE = "SAVE_PAGE" as const;
export const CHECK_DUPLICATE = "CHECK_DUPLICATE" as const;

export type { ExistingPage };

export interface GetStatusRequest {
  type: typeof GET_STATUS;
}

export interface GetActivePageRequest {
  type: typeof GET_ACTIVE_PAGE;
}

export interface StatusPayload {
  backendUrl: string;
  backendOrigin: string;
  hasToken: boolean;
  permissionGranted: boolean;
  health: HealthResponse | null;
  healthError: string | null;
  authenticated: boolean | null;
  authError: string | null;
}

export type StatusResponse =
  | { ok: true; status: StatusPayload }
  | { ok: false; error: string };

export type ActivePageErrorCode =
  | "NO_ACTIVE_TAB"
  | "TAB_URL_UNAVAILABLE"
  | "UNKNOWN";

export type ActivePageResponse =
  | { ok: true; page: PageInfo }
  | {
      ok: false;
      error: { code: ActivePageErrorCode; message: string };
    };

export interface GetPageMetadataRequest {
  type: typeof GET_PAGE_METADATA;
}

export type PageMetadataErrorCode =
  | ActivePageErrorCode
  | "UNSUPPORTED_PAGE"
  | "EXTRACTION_FAILED";

/**
 * Where the extractor's input came from:
 * - `page`: a validated snapshot collected from the live page.
 * - `tab`: only the tab's URL and title, because the page could not be read
 *   (restricted page, injection failure, or an unusable snapshot).
 */
export type SnapshotSource = "page" | "tab";

export type PageMetadataResponse =
  | {
      ok: true;
      metadata: PageMetadata;
      extractor: string;
      snapshotSource: SnapshotSource;
    }
  | {
      ok: false;
      error: { code: PageMetadataErrorCode; message: string };
    };

export interface GetNotionSchemaRequest {
  type: typeof GET_NOTION_SCHEMA;
}

export interface SavePageRequest {
  type: typeof SAVE_PAGE;
  page: CreatePageRequest;
}

export interface CheckDuplicateRequest {
  type: typeof CHECK_DUPLICATE;
  url: string;
}

export type NotionSchema = NotionSchemaResponse["schema"];

/**
 * Why a backend request failed, as the popup needs to explain it:
 * - NOT_CONFIGURED: no API token saved, or the backend URL is invalid.
 * - BACKEND_UNAVAILABLE: the backend could not be reached.
 * - UNAUTHORIZED: the backend rejected the API token.
 * - VALIDATION / UNKNOWN_OPTION / DUPLICATE / NOTION_ERROR / RATE_LIMITED:
 *   the backend's own error codes, passed through with its message.
 * - UNEXPECTED_RESPONSE: the backend replied with something unrecognisable.
 */
export type BackendErrorCode =
  | "NOT_CONFIGURED"
  | "BACKEND_UNAVAILABLE"
  | "UNAUTHORIZED"
  | "VALIDATION"
  | "UNKNOWN_OPTION"
  | "DUPLICATE"
  | "NOTION_ERROR"
  | "RATE_LIMITED"
  | "UNEXPECTED_RESPONSE";

export interface BackendError {
  code: BackendErrorCode;
  message: string;
}

export type NotionSchemaResult =
  | { ok: true; schema: NotionSchema }
  | { ok: false; error: BackendError };

/**
 * `uncertain` means the page may have been created even though the save was
 * not confirmed. The popup must not resend automatically in that case.
 */
export type SavePageResult =
  | { ok: true; page: { id: string; url: string } }
  | {
      ok: false;
      uncertain: boolean;
      error: BackendError;
      /** With DUPLICATE: the page that already has this link. */
      existingPage?: ExistingPage;
    };

/**
 * `duplicate` is the existing page, or null when the link is new. A failed
 * check is an error, never "no duplicate".
 */
export type DuplicateCheckResult =
  | { ok: true; duplicate: ExistingPage | null }
  | { ok: false; error: BackendError };
