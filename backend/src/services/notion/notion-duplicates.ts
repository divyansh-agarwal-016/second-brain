import { z } from "zod";
import { ErrorCode, normalizePageUrl, youtubeIds, type ExistingPage } from "@sbc/shared";
import type { NotionClient } from "./notion-client";
import {
  fetchContentLibrarySchema,
  NotionServiceError,
  requestFailure,
  type NotionSchema,
  type SchemaTarget,
} from "./notion-schema";

/**
 * Finds Content Library pages whose Link is the same resource as a given URL.
 *
 * Read-only: the only Notion call is the data source query (a POST that reads).
 * Nothing is created, updated or archived.
 *
 * Matching is exact after normalizePageUrl, the same normalisation the
 * extension applies before saving. Notion's filter is only used to narrow the
 * candidates (Link contains the host and path and each query segment, or a
 * YouTube link's video and playlist ids); every
 * candidate's stored link is then normalised and compared exactly. A link
 * stored with tracking parameters therefore still matches, and another video
 * on the same /watch path does not.
 *
 * Any failure is an error. A check that could not run never reports "no
 * duplicate".
 */

const TITLE_PROPERTY = "Title";
const LINK_PROPERTY = "Link";

const PAGE_SIZE = 100;
/** Candidates are narrow; this many pages of them means something is off. */
const MAX_QUERY_PAGES = 10;
const MAX_QUERY_SEGMENTS = 4;

const richTextSchema = z.array(z.object({ plain_text: z.string() }).loose());

const candidateSchema = z
  .object({
    object: z.literal("page"),
    id: z.string().min(1),
    url: z.string().min(1),
    created_time: z.string().optional(),
    properties: z.record(z.string(), z.unknown()),
  })
  .loose();

const queryResponseSchema = z
  .object({
    results: z.array(z.unknown()),
    has_more: z.boolean(),
    next_cursor: z.string().nullable().optional(),
  })
  .loose();

const linkValueSchema = z.object({ url: z.string().nullable() }).loose();
const titleValueSchema = z.object({ title: richTextSchema }).loose();

export interface DuplicateMatches {
  normalizedUrl: string;
  /** Most recently created first. */
  matches: ExistingPage[];
}

/**
 * Notion filter for candidates: Link contains the host and path, and each of
 * the first query segments, as they appear in the normalised URL.
 *
 * YouTube links are searched by their ids instead: a video can be stored as
 * youtu.be/ID, watch?v=ID&t=30 or embed/ID, none of which contains the
 * canonical host and path. Candidates are still compared exactly afterwards.
 */
export function candidateFilter(normalizedUrl: string): Record<string, unknown> {
  const url = new URL(normalizedUrl);
  const youtube = youtubeIds(normalizedUrl);
  const tokens: string[] = [];
  if (youtube) {
    if (youtube.videoId) tokens.push(youtube.videoId);
    if (youtube.playlistId) tokens.push(youtube.playlistId);
  } else {
    tokens.push(url.host + (url.pathname === "/" ? "" : url.pathname));
    if (url.search) {
      tokens.push(...url.search.slice(1).split("&").filter(Boolean).slice(0, MAX_QUERY_SEGMENTS));
    }
  }

  const conditions = tokens.map((token) => ({
    property: LINK_PROPERTY,
    url: { contains: token },
  }));
  return conditions.length === 1 ? conditions[0]! : { and: conditions };
}

function badResponse(): NotionServiceError {
  return new NotionServiceError(
    502,
    ErrorCode.NOTION_ERROR,
    "Could not check for duplicates: Notion returned an unreadable list of pages.",
  );
}

function checkFailure(error: unknown): NotionServiceError {
  if (error instanceof NotionServiceError) {
    return error;
  }
  const failure = requestFailure(error, "data source");
  return new NotionServiceError(
    failure.httpStatus,
    failure.code,
    `Could not check for duplicates. ${failure.message}`,
  );
}

function pageTitle(properties: Record<string, unknown>): string {
  const value = titleValueSchema.safeParse(properties[TITLE_PROPERTY]);
  const title = value.success ? value.data.title.map((part) => part.plain_text).join("").trim() : "";
  return title || "Untitled";
}

/**
 * Lists the pages in an already-read schema's data source whose Link
 * normalises to the same URL. The caller has validated `url` as http(s).
 */
export async function findDuplicatePages(
  client: NotionClient,
  schema: NotionSchema,
  url: string,
): Promise<DuplicateMatches> {
  const normalizedUrl = normalizePageUrl(url);
  const filter = candidateFilter(normalizedUrl);

  // 2026-12-01 returns only the title unless the wanted properties are named.
  const query = new URLSearchParams([
    ["filter_properties", TITLE_PROPERTY],
    ["filter_properties", LINK_PROPERTY],
  ]);
  const path = `/data_sources/${encodeURIComponent(schema.dataSource.id)}/query?${query}`;

  const matches: Array<ExistingPage & { createdTime: string }> = [];
  let cursor: string | null = null;

  for (let pageNumber = 0; ; pageNumber += 1) {
    if (pageNumber >= MAX_QUERY_PAGES) {
      throw new NotionServiceError(
        502,
        ErrorCode.NOTION_ERROR,
        `Could not check for duplicates: more than ${MAX_QUERY_PAGES * PAGE_SIZE} Content Library pages have similar links.`,
      );
    }

    let raw: unknown;
    try {
      raw = await client.post(path, {
        filter,
        page_size: PAGE_SIZE,
        ...(cursor ? { start_cursor: cursor } : {}),
      });
    } catch (error) {
      throw checkFailure(error);
    }

    const response = queryResponseSchema.safeParse(raw);
    if (!response.success) {
      throw badResponse();
    }

    for (const result of response.data.results) {
      const page = candidateSchema.safeParse(result);
      if (!page.success) {
        throw badResponse();
      }
      const link = linkValueSchema.safeParse(page.data.properties[LINK_PROPERTY]);
      if (!link.success) {
        // Without the Link value the comparison cannot be made.
        throw badResponse();
      }
      const storedUrl = link.data.url?.trim();
      if (storedUrl && normalizePageUrl(storedUrl) === normalizedUrl) {
        matches.push({
          id: page.data.id,
          url: page.data.url,
          title: pageTitle(page.data.properties),
          createdTime: page.data.created_time ?? "",
        });
      }
    }

    if (!response.data.has_more) {
      break;
    }
    if (!response.data.next_cursor) {
      throw badResponse();
    }
    cursor = response.data.next_cursor;
  }

  matches.sort((a, b) => b.createdTime.localeCompare(a.createdTime));
  return {
    normalizedUrl,
    matches: matches.map(({ id, url: pageUrl, title }) => ({ id, url: pageUrl, title })),
  };
}

/** Throws when the Content Library no longer has the expected properties. */
export function assertContract(schema: NotionSchema, consequence: string): void {
  if (schema.contract.valid) {
    return;
  }
  const problems = schema.contract.checks
    .filter((check) => check.status !== "ok")
    .map((check) => `${check.name}: ${check.message ?? check.status}`);
  throw new NotionServiceError(
    502,
    ErrorCode.NOTION_ERROR,
    `The Content Library no longer matches what the extension expects, so ${consequence}. ${problems.join(" ")}`,
  );
}

/** POST /api/check-duplicate: reads the schema, then looks for the link. */
export async function checkDuplicate(
  client: NotionClient,
  target: SchemaTarget,
  url: string,
): Promise<DuplicateMatches> {
  const schema = await fetchContentLibrarySchema(client, target);
  assertContract(schema, "duplicates could not be checked");
  return findDuplicatePages(client, schema, url);
}

/** Refuses a save whose link is already in the Content Library. */
export class DuplicatePageError extends NotionServiceError {
  constructor(readonly existingPage: ExistingPage) {
    super(
      409,
      ErrorCode.DUPLICATE,
      `This link is already in the Content Library as "${existingPage.title}". Nothing was saved.`,
    );
    this.name = "DuplicatePageError";
  }
}
