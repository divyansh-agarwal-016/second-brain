import { z } from "zod";
import { ERROR_CODES, SERVICE_NAME } from "./constants";

/**
 * The API contract shared by the extension and the backend.
 * Keep this package free of Node- or browser-only imports.
 */

// Extensions run under an MV3 CSP that forbids eval. Zod's JIT path probes
// `new Function("")` when an object schema is created, and Firefox reports that
// caught probe as a CSP violation. `jitless` skips the probe and the generated
// fast-path code, so parsing stays interpreted and CSP-clean. The backend uses
// the same schemas; interpreted parsing is fine for this API's small payloads.
z.config({ jitless: true });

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

/**
 * Normalised response from the backend's YouTube oEmbed proxy. The proxy is
 * only used as a fallback when live YouTube DOM metadata is missing or stale.
 */
export const youtubeOEmbedMetadataSchema = z.object({
  title: z.string().min(1),
  thumbnailUrl: z.string().min(1).nullable(),
  authorName: z.string().min(1).nullable(),
  providerName: z.string().min(1).nullable(),
});

export type YouTubeOEmbedMetadata = z.infer<
  typeof youtubeOEmbedMetadataSchema
>;

export const youtubeOEmbedResponseSchema = z.object({
  ok: z.literal(true),
  metadata: youtubeOEmbedMetadataSchema,
});

export type YouTubeOEmbedResponse = z.infer<
  typeof youtubeOEmbedResponseSchema
>;
