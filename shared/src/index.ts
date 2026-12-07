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
export * from "./url";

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

/** An existing Content Library page with the same normalised link. */
export const existingPageSchema = z.object({
  id: z.string().min(1),
  url: z.string().min(1),
  title: z.string(),
});

export type ExistingPage = z.infer<typeof existingPageSchema>;

export const apiErrorSchema = z.object({
  ok: z.literal(false),
  error: z.object({
    code: errorCodeSchema,
    message: z.string().min(1),
    /** Only with DUPLICATE (HTTP 409): the page that already has this link. */
    existingPage: existingPageSchema.optional(),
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

/**
 * GET /api/notion/schema: the Content Library data source's real property
 * schema, plus a check against the properties the extension expects.
 */
export const notionOptionSchema = z.object({
  id: z.string(),
  name: z.string(),
  color: z.string().nullable(),
});

export type NotionOption = z.infer<typeof notionOptionSchema>;

export const notionStatusGroupSchema = z.object({
  name: z.string(),
  optionNames: z.array(z.string()),
});

export const notionPropertySchema = z.object({
  id: z.string(),
  name: z.string(),
  type: z.string(),
  /** Present for select, multi_select and status properties. */
  options: z.array(notionOptionSchema).optional(),
  /** Present for status properties. */
  groups: z.array(notionStatusGroupSchema).optional(),
});

export type NotionProperty = z.infer<typeof notionPropertySchema>;

export const contractCheckSchema = z.object({
  name: z.string(),
  acceptedTypes: z.array(z.string()),
  status: z.enum(["ok", "missing", "unexpected_type"]),
  actualType: z.string().nullable(),
  message: z.string().nullable(),
});

export type ContractCheck = z.infer<typeof contractCheckSchema>;

export const notionSchemaResponseSchema = z.object({
  ok: z.literal(true),
  schema: z.object({
    notionVersion: z.string(),
    database: z.object({ id: z.string(), title: z.string() }),
    dataSource: z.object({ id: z.string(), name: z.string() }),
    properties: z.array(notionPropertySchema),
    contract: z.object({
      valid: z.boolean(),
      checks: z.array(contractCheckSchema),
    }),
  }),
});

export type NotionSchemaResponse = z.infer<typeof notionSchemaResponseSchema>;

/**
 * POST /api/pages: create a new page in the Content Library.
 *
 * Select values (type, status, category, nextAction) are option names. Their
 * validity is checked by the backend against the live Notion options, because
 * Notion silently adds an unknown option to the database otherwise. Unknown
 * keys, including `rating`, are rejected: Rating is never set on save.
 */
const NOTION_TEXT_MAX = 2000;

const selectValue = z.string().trim().min(1, "required").max(100);

const httpUrl = z
  .string()
  .trim()
  .min(1, "required")
  .max(NOTION_TEXT_MAX)
  .refine((value) => {
    try {
      const url = new URL(value);
      return (url.protocol === "http:" || url.protocol === "https:") && Boolean(url.hostname);
    } catch {
      return false;
    }
  }, "must be a complete http:// or https:// URL");

export const createPageRequestSchema = z
  .object({
    title: z.string().trim().min(1, "required").max(NOTION_TEXT_MAX),
    url: httpUrl,
    type: selectValue,
    status: selectValue,
    category: selectValue,
    nextAction: selectValue,
    whySaved: z
      .string()
      .max(NOTION_TEXT_MAX)
      .optional()
      .transform((value) => value?.trim() || undefined),
    /**
     * Must be exactly `true` to create a page whose link is already in the
     * Content Library; otherwise such a save is refused with 409 DUPLICATE.
     * Only sent after the user chooses Save Anyway. Bypasses nothing else.
     */
    allowDuplicate: z.boolean().default(false),
  })
  .strict();

export type CreatePageRequest = z.input<typeof createPageRequestSchema>;
export type ValidatedCreatePageRequest = z.output<typeof createPageRequestSchema>;

export const createPageResponseSchema = z.object({
  ok: z.literal(true),
  created: z.literal(true),
  page: z.object({
    id: z.string().min(1),
    url: z.string().min(1),
  }),
});

export type CreatePageResponse = z.infer<typeof createPageResponseSchema>;

/**
 * POST /api/check-duplicate: is this link already in the Content Library?
 * Read-only. Links are compared exactly after normalizePageUrl.
 */
export const duplicateCheckRequestSchema = z.object({ url: httpUrl }).strict();

export type DuplicateCheckRequest = z.input<typeof duplicateCheckRequestSchema>;

export const duplicateCheckResponseSchema = z.discriminatedUnion("isDuplicate", [
  z.object({
    ok: z.literal(true),
    isDuplicate: z.literal(false),
    normalizedUrl: z.string(),
  }),
  z.object({
    ok: z.literal(true),
    isDuplicate: z.literal(true),
    normalizedUrl: z.string(),
    /** The most recently created match. */
    page: existingPageSchema,
    matchCount: z.number().int().min(1),
  }),
]);

export type DuplicateCheckResponse = z.infer<typeof duplicateCheckResponseSchema>;
