import type { HealthResponse } from "@sbc/shared";
import type { PageInfo } from "./page/page-info";

export const GET_STATUS = "GET_STATUS" as const;
export const GET_ACTIVE_PAGE = "GET_ACTIVE_PAGE" as const;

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
