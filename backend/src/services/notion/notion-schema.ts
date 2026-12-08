import { z } from "zod";
import {
  ErrorCode,
  type ContractCheck,
  type NotionProperty,
  type NotionSchemaResponse,
} from "@sbc/shared";
import {
  NOTION_VERSION,
  NotionRequestError,
  type NotionClient,
} from "./notion-client";

/**
 * Read-only discovery of the Content Library schema:
 * database → its data source → the data source's properties.
 *
 * Since API version 2025-09-03 a database is a container for one or more data
 * sources, and properties belong to the data source, not the database.
 */

export type NotionSchema = NotionSchemaResponse["schema"];

export interface ContractEntry {
  name: string;
  acceptedTypes: string[];
}

/**
 * Properties the extension expects, with the Notion types it can work with.
 * Names must match exactly. The types are what saving can support, not a
 * guess at the real database: discovery reports whatever is actually there.
 */
export const CONTENT_LIBRARY_CONTRACT: readonly ContractEntry[] = [
  { name: "Title", acceptedTypes: ["title"] },
  { name: "Link", acceptedTypes: ["url"] },
  { name: "Type", acceptedTypes: ["select"] },
  { name: "Status", acceptedTypes: ["status", "select"] },
  { name: "Category", acceptedTypes: ["select", "multi_select"] },
  { name: "Next Action", acceptedTypes: ["select", "multi_select", "status"] },
  { name: "Why Saved?", acceptedTypes: ["rich_text"] },
  { name: "Rating", acceptedTypes: ["select", "number"] },
];

/** A Notion failure already translated to an HTTP status and API error. */
export class NotionServiceError extends Error {
  constructor(
    readonly httpStatus: number,
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "NotionServiceError";
  }
}

/**
 * Accepts a database ID with or without hyphens, or a Notion database URL.
 * In a URL the ID is the 32-hex run at the end of the path; the `?v=` view ID
 * in the query string is ignored.
 */
export function normaliseNotionId(raw: string): string | null {
  const value = raw.trim();
  if (!value) {
    return null;
  }

  let hex: string | undefined;
  let url: URL | null = null;
  try {
    url = new URL(value);
  } catch {
    url = null;
  }

  if (url && (url.protocol === "https:" || url.protocol === "http:")) {
    const lastSegment = url.pathname.split("/").filter(Boolean).at(-1) ?? "";
    hex = lastSegment.replace(/-/g, "").match(/([0-9a-fA-F]{32})$/)?.[1];
  } else {
    const compact = value.replace(/-/g, "");
    hex = /^[0-9a-fA-F]{32}$/.test(compact) ? compact : undefined;
  }

  if (!hex) {
    return null;
  }

  const id = hex.toLowerCase();
  return `${id.slice(0, 8)}-${id.slice(8, 12)}-${id.slice(12, 16)}-${id.slice(16, 20)}-${id.slice(20)}`;
}

const richTextSchema = z.array(z.object({ plain_text: z.string() }).loose());

const databaseSchema = z
  .object({
    object: z.literal("database"),
    id: z.string(),
    title: richTextSchema.optional(),
    data_sources: z.array(z.object({ id: z.string(), name: z.string() }).loose()).optional(),
  })
  .loose();

const optionSchema = z
  .object({ id: z.string(), name: z.string(), color: z.string().nullish() })
  .loose();

const rawPropertySchema = z
  .object({
    id: z.string(),
    name: z.string(),
    type: z.string(),
    select: z.object({ options: z.array(optionSchema) }).loose().optional(),
    multi_select: z.object({ options: z.array(optionSchema) }).loose().optional(),
    status: z
      .object({
        options: z.array(optionSchema),
        groups: z
          .array(z.object({ name: z.string(), option_ids: z.array(z.string()) }).loose())
          .optional(),
      })
      .loose()
      .optional(),
  })
  .loose();

const dataSourceSchema = z
  .object({
    object: z.literal("data_source"),
    id: z.string(),
    title: richTextSchema.optional(),
    properties: z.record(z.string(), rawPropertySchema),
  })
  .loose();

function plainText(richText: Array<{ plain_text: string }> | undefined): string {
  return (richText ?? []).map((part) => part.plain_text).join("").trim();
}

function toProperty(raw: z.infer<typeof rawPropertySchema>): NotionProperty {
  const property: NotionProperty = { id: raw.id, name: raw.name, type: raw.type };
  const config =
    raw.type === "select"
      ? raw.select
      : raw.type === "multi_select"
        ? raw.multi_select
        : raw.type === "status"
          ? raw.status
          : undefined;

  if (config) {
    property.options = config.options.map((option) => ({
      id: option.id,
      name: option.name,
      color: option.color ?? null,
    }));
  }

  if (raw.type === "status" && raw.status) {
    const names = new Map(raw.status.options.map((option) => [option.id, option.name]));
    property.groups = (raw.status.groups ?? []).map((group) => ({
      name: group.name,
      optionNames: group.option_ids
        .map((id) => names.get(id))
        .filter((name): name is string => name !== undefined),
    }));
  }

  return property;
}

export function checkContract(
  properties: NotionProperty[],
  contract: readonly ContractEntry[] = CONTENT_LIBRARY_CONTRACT,
): { valid: boolean; checks: ContractCheck[] } {
  const checks = contract.map((entry): ContractCheck => {
    const base = { name: entry.name, acceptedTypes: [...entry.acceptedTypes] };
    const property = properties.find((candidate) => candidate.name === entry.name);

    if (!property) {
      const near = properties.find(
        (candidate) => candidate.name.trim().toLowerCase() === entry.name.toLowerCase(),
      );
      const titleProperty =
        entry.acceptedTypes.includes("title") && properties.find((p) => p.type === "title");
      const message = near
        ? `Not found. A property named "${near.name}" exists; names must match exactly.`
        : titleProperty
          ? `Not found. The title property is named "${titleProperty.name}".`
          : "Not found in the data source.";
      return { ...base, status: "missing", actualType: null, message };
    }

    if (!entry.acceptedTypes.includes(property.type)) {
      return {
        ...base,
        status: "unexpected_type",
        actualType: property.type,
        message: `Type is ${property.type}; expected ${entry.acceptedTypes.join(" or ")}.`,
      };
    }

    return { ...base, status: "ok", actualType: property.type, message: null };
  });

  return { valid: checks.every((check) => check.status === "ok"), checks };
}

export function requestFailure(
  error: unknown,
  what: "database" | "data source",
): NotionServiceError {
  if (!(error instanceof NotionRequestError)) {
    return new NotionServiceError(502, ErrorCode.NOTION_ERROR, `Reading the Notion ${what} failed.`);
  }

  const detail = error.notionCode ? ` (Notion: ${error.notionCode})` : "";

  switch (error.kind) {
    case "unauthorized":
      return new NotionServiceError(
        502,
        ErrorCode.NOTION_ERROR,
        `Notion rejected the integration token. Check NOTION_TOKEN in the backend's environment variables${detail}.`,
      );
    case "not_found":
      return new NotionServiceError(
        502,
        ErrorCode.NOTION_ERROR,
        what === "database"
          ? `Notion could not find the database, or it is not shared with the integration. Check NOTION_DATABASE_ID, and in Notion add the integration under the database's ••• → Connections${detail}.`
          : `Notion could not find the data source, or the integration cannot access it. Check NOTION_DATA_SOURCE_ID and the database's connections${detail}.`,
      );
    case "forbidden":
      return new NotionServiceError(
        502,
        ErrorCode.NOTION_ERROR,
        `The integration is not allowed to read this ${what}. Make sure it has the "Read content" capability${detail}.`,
      );
    case "invalid_request":
      return new NotionServiceError(
        502,
        ErrorCode.NOTION_ERROR,
        `Notion rejected the request for the ${what}: ${error.message}${detail}`,
      );
    case "rate_limited":
      return new NotionServiceError(
        503,
        ErrorCode.RATE_LIMITED,
        `Notion's rate limit was reached. Try again${error.retryAfterSeconds ? ` in ${error.retryAfterSeconds} seconds` : " shortly"}.`,
      );
    case "timeout":
    case "unavailable":
      return new NotionServiceError(
        502,
        ErrorCode.NOTION_ERROR,
        `Notion is unavailable or did not respond while reading the ${what}.`,
      );
    case "bad_response":
      return new NotionServiceError(
        502,
        ErrorCode.NOTION_ERROR,
        `Notion returned an unreadable response for the ${what}.`,
      );
  }
}

async function getOrFail(
  client: NotionClient,
  path: string,
  what: "database" | "data source",
): Promise<unknown> {
  try {
    return await client.get(path);
  } catch (error) {
    throw requestFailure(error, what);
  }
}

export interface SchemaTarget {
  databaseId: string;
  /** Needed only when the database has more than one data source. */
  dataSourceId?: string | null;
}

export async function fetchContentLibrarySchema(
  client: NotionClient,
  target: SchemaTarget,
): Promise<NotionSchema> {
  const rawDatabase = await getOrFail(
    client,
    `/databases/${encodeURIComponent(target.databaseId)}`,
    "database",
  );
  const database = databaseSchema.safeParse(rawDatabase);
  if (!database.success) {
    throw new NotionServiceError(
      502,
      ErrorCode.NOTION_ERROR,
      "Notion returned an unexpected database object. Check that NOTION_DATABASE_ID is a database ID, not a page or data source ID.",
    );
  }

  const sources = database.data.data_sources ?? [];
  if (sources.length === 0) {
    throw new NotionServiceError(
      502,
      ErrorCode.NOTION_ERROR,
      "The database has no data source the integration can read.",
    );
  }

  let source = sources[0]!;
  if (target.dataSourceId) {
    const wanted = target.dataSourceId.replace(/-/g, "").toLowerCase();
    const match = sources.find((s) => s.id.replace(/-/g, "").toLowerCase() === wanted);
    if (!match) {
      throw new NotionServiceError(
        502,
        ErrorCode.NOTION_ERROR,
        `NOTION_DATA_SOURCE_ID does not belong to this database. Its data sources are: ${sources
          .map((s) => `"${s.name}" (${s.id})`)
          .join(", ")}.`,
      );
    }
    source = match;
  } else if (sources.length > 1) {
    throw new NotionServiceError(
      502,
      ErrorCode.NOTION_ERROR,
      `The database has ${sources.length} data sources. Set NOTION_DATA_SOURCE_ID to one of: ${sources
        .map((s) => `"${s.name}" (${s.id})`)
        .join(", ")}.`,
    );
  }

  const rawDataSource = await getOrFail(
    client,
    `/data_sources/${encodeURIComponent(source.id)}`,
    "data source",
  );
  const dataSource = dataSourceSchema.safeParse(rawDataSource);
  if (!dataSource.success) {
    throw new NotionServiceError(
      502,
      ErrorCode.NOTION_ERROR,
      "Notion returned an unexpected data source object.",
    );
  }

  const properties = Object.values(dataSource.data.properties)
    .map(toProperty)
    .sort((a, b) => a.name.localeCompare(b.name));

  return {
    notionVersion: NOTION_VERSION,
    database: { id: database.data.id, title: plainText(database.data.title) },
    dataSource: {
      id: dataSource.data.id,
      name: plainText(dataSource.data.title) || source.name,
    },
    properties,
    contract: checkContract(properties),
  };
}
