/**
 * Values safe to import from any context, including pages that should not
 * bundle a validation library.
 */

export const SERVICE_NAME = "second-brain-capture-api";
export const SERVICE_VERSION = "0.1.0";

export const DEFAULT_PORT = 3000;

export const RATE_LIMIT_WINDOW_MS = 60_000;
export const RATE_LIMIT_MAX = 120;

/**
 * Sent by POST /api/pages when Notion may have created the page but did not
 * confirm it (timeout, lost connection, unreadable reply). Clients look for
 * this sentence to tell an unconfirmed save from a definite failure, and must
 * not resend automatically.
 */
export const SAVE_UNCONFIRMED_NOTE =
  "It may still have been created: check the Content Library before saving again.";

export const ErrorCode = {
  UNAUTHORIZED: "UNAUTHORIZED",
  VALIDATION: "VALIDATION",
  UNKNOWN_OPTION: "UNKNOWN_OPTION",
  DUPLICATE: "DUPLICATE",
  NOTION_ERROR: "NOTION_ERROR",
  RATE_LIMITED: "RATE_LIMITED",
  NOT_FOUND: "NOT_FOUND",
  PAYLOAD_TOO_LARGE: "PAYLOAD_TOO_LARGE",
  INTERNAL: "INTERNAL",
} as const;

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

export const ERROR_CODES = [
  ErrorCode.UNAUTHORIZED,
  ErrorCode.VALIDATION,
  ErrorCode.UNKNOWN_OPTION,
  ErrorCode.DUPLICATE,
  ErrorCode.NOTION_ERROR,
  ErrorCode.RATE_LIMITED,
  ErrorCode.NOT_FOUND,
  ErrorCode.PAYLOAD_TOO_LARGE,
  ErrorCode.INTERNAL,
] as const;
