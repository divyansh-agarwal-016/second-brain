import type { ApiErrorResponse, ErrorCode, ExistingPage } from "@sbc/shared";

export function apiErrorBody(
  code: ErrorCode,
  message: string,
  existingPage?: ExistingPage,
): ApiErrorResponse {
  return {
    ok: false,
    error: {
      code,
      message,
      ...(existingPage ? { existingPage } : {}),
    },
  };
}
