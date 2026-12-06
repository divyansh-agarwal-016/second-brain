import type { HealthResponse } from "@sbc/shared";
import type { PageMetadata } from "./extractors/types";
import type { PageInfo } from "./page/page-info";

export const GET_STATUS = "GET_STATUS" as const;
export const GET_ACTIVE_PAGE = "GET_ACTIVE_PAGE" as const;
export const GET_PAGE_METADATA = "GET_PAGE_METADATA" as const;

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
