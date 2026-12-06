import type { ErrorRequestHandler, RequestHandler } from "express";
import { ErrorCode } from "@sbc/shared";
import { apiErrorBody } from "../utils/api-error";

export const notFoundHandler: RequestHandler = (_req, res) => {
  res.status(404).json(apiErrorBody(ErrorCode.INTERNAL, "Route not found."));
};

export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  const type = (error as { type?: unknown } | null)?.type;

  if (type === "entity.parse.failed") {
    res
      .status(400)
      .json(apiErrorBody(ErrorCode.VALIDATION, "Request body is not valid JSON."));
    return;
  }

  console.error("Unhandled backend error:", error);
  res
    .status(500)
    .json(apiErrorBody(ErrorCode.INTERNAL, "An unexpected server error occurred."));
};
