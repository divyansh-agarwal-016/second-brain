import { z } from "zod";
import { ERROR_CODES, SERVICE_NAME } from "./constants";

/**
 * The API contract shared by the extension and the backend.
 * Keep this package free of Node- or browser-only imports.
 */

export * from "./constants";

export const errorCodeSchema = z.enum(ERROR_CODES);

export const healthResponseSchema = z.object({
  ok: z.literal(true),
  service: z.literal(SERVICE_NAME),
  version: z.string().min(1),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;

export const pingResponseSchema = z.object({
  ok: z.literal(true),
  authenticated: z.literal(true),
});

export type PingResponse = z.infer<typeof pingResponseSchema>;

export const apiErrorSchema = z.object({
  ok: z.literal(false),
  error: z.object({
    code: errorCodeSchema,
    message: z.string().min(1),
  }),
});

export type ApiErrorResponse = z.infer<typeof apiErrorSchema>;
