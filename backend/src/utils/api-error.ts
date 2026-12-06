import type { ApiErrorResponse, ErrorCode } from "@sbc/shared";

export function apiErrorBody(code: ErrorCode, message: string): ApiErrorResponse {
  return {
    ok: false,
    error: {
      code,
      message,
    },
  };
}
