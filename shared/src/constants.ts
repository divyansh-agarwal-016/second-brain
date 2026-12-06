/**
 * Values safe to import from any context, including pages that should not
 * bundle a validation library.
 */

export const SERVICE_NAME = "second-brain-capture-api";
export const SERVICE_VERSION = "0.1.0";

export const DEFAULT_BACKEND_URL = "http://localhost:3000";
export const DEFAULT_PORT = 3000;

export const RATE_LIMIT_WINDOW_MS = 60_000;
export const RATE_LIMIT_MAX = 120;

export const ErrorCode = {
  UNAUTHORIZED: "UNAUTHORIZED",
  VALIDATION: "VALIDATION",
  UNKNOWN_OPTION: "UNKNOWN_OPTION",
  DUPLICATE: "DUPLICATE",
  NOTION_ERROR: "NOTION_ERROR",
  RATE_LIMITED: "RATE_LIMITED",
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
  ErrorCode.INTERNAL,
] as const;
