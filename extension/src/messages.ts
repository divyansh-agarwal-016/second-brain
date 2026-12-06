import type { HealthResponse } from "@sbc/shared";

export const GET_STATUS = "GET_STATUS" as const;

export interface GetStatusRequest {
  type: typeof GET_STATUS;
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
