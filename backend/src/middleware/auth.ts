import { createHash, timingSafeEqual } from "node:crypto";
import type { RequestHandler } from "express";
import { ErrorCode } from "@sbc/shared";
import { apiErrorBody } from "../utils/api-error";

function digest(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

/**
 * Authentication is by token rather than Origin: Firefox extension origins are
 * random per install (moz-extension://<uuid>), so an origin allowlist is not
 * portable. Hashing both sides keeps the comparison constant-time even when
 * the supplied token has a different length.
 */
export function requireToken(expectedToken: string): RequestHandler {
  const expectedDigest = digest(expectedToken);

  return (req, res, next) => {
    const providedToken = req.get("x-api-token");

    if (!providedToken || !timingSafeEqual(digest(providedToken), expectedDigest)) {
      res
        .status(401)
        .json(apiErrorBody(ErrorCode.UNAUTHORIZED, "Missing or invalid API token."));
      return;
    }

    next();
  };
}
