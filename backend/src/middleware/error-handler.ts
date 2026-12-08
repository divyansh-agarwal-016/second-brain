import type { ErrorRequestHandler, RequestHandler } from "express";
import { ErrorCode } from "@sbc/shared";
import { apiErrorBody } from "../utils/api-error";

/** Largest JSON body express.json accepts, in KiB (1 KB = 1024 bytes). */
export const REQUEST_BODY_LIMIT_KB = 64;

/**
 * The error's stack (or message) and its cause's code, for the server log.
 * Deliberately not the whole object: errors can carry extra properties such
 * as request bodies or headers, which must never reach the log.
 */
export function describeForLog(error: unknown): string {
  if (!(error instanceof Error)) return `non-Error value of type ${typeof error}`;
  const cause = (error as { cause?: unknown }).cause;
  const causeCode =
    cause && typeof cause === "object" && typeof (cause as { code?: unknown }).code === "string"
      ? ` (cause: ${(cause as { code: string }).code})`
      : "";
  return `${error.stack ?? `${error.name}: ${error.message}`}${causeCode}`;
}

export const notFoundHandler: RequestHandler = (_req, res) => {
  res.status(404).json(apiErrorBody(ErrorCode.NOT_FOUND, "Route not found."));
};

export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  const type = (error as { type?: unknown } | null)?.type;

  if (type === "entity.parse.failed") {
    res
      .status(400)
      .json(apiErrorBody(ErrorCode.VALIDATION, "Request body is not valid JSON."));
    return;
  }

  // express.json rejects a body over its limit before reading it all. This is
  // the client's mistake, not a server fault: answer 413 and do not log it.
  if (type === "entity.too.large") {
    res
      .status(413)
      .json(
        apiErrorBody(
          ErrorCode.PAYLOAD_TOO_LARGE,
          `Request body is too large. The limit is ${REQUEST_BODY_LIMIT_KB} KB.`,
        ),
      );
    return;
  }

  console.error(`Unhandled backend error: ${describeForLog(error)}`);
  res
    .status(500)
    .json(apiErrorBody(ErrorCode.INTERNAL, "An unexpected server error occurred."));
};
