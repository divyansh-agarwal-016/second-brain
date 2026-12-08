import { z } from "zod";
import {
  ErrorCode,
  SAVE_UNCONFIRMED_NOTE,
  type NotionProperty,
  type ValidatedCreatePageRequest,
} from "@sbc/shared";
import { NotionRequestError, type NotionClient } from "./notion-client";
import { assertContract, DuplicatePageError, findDuplicatePages } from "./notion-duplicates";
import {
  fetchContentLibrarySchema,
  NotionServiceError,
  type NotionSchema,
  type SchemaTarget,
} from "./notion-schema";

/**
 * Creates one new page in the Content Library data source.
 *
 * Every call reads the live schema first, so option lists are always current,
 * and checks each choice against it. Notion would otherwise add an unknown
 * select option to the database. Unless allowDuplicate is true, it then
 * refuses a link that is already in the Content Library (409 DUPLICATE),
 * which also catches a page added since the popup's own check. The only write
 * is POST /v1/pages: nothing is updated, and Rating is never set.
 */

type ChoiceField = "type" | "status" | "category" | "nextAction";

/** Request field → Notion property name. */
const CHOICE_PROPERTIES: Record<ChoiceField, string> = {
  type: "Type",
  status: "Status",
  category: "Category",
  nextAction: "Next Action",
};

const TITLE_PROPERTY = "Title";
const LINK_PROPERTY = "Link";
const WHY_SAVED_PROPERTY = "Why Saved?";

const createdPageSchema = z
  .object({ object: z.literal("page"), id: z.string().min(1), url: z.string().min(1) })
  .loose();

export interface CreatedPage {
  id: string;
  url: string;
}

function findProperty(schema: NotionSchema, name: string): NotionProperty {
  const property = schema.properties.find((candidate) => candidate.name === name);
  if (!property) {
    // The contract check below makes this unreachable; kept as a guard.
    throw new NotionServiceError(
      502,
      ErrorCode.NOTION_ERROR,
      `The Content Library has no "${name}" property.`,
    );
  }
  return property;
}

/** The value to send for a choice property, in the shape its type needs. */
function choiceValue(property: NotionProperty, name: string): Record<string, unknown> {
  switch (property.type) {
    case "select":
      return { select: { name } };
    case "status":
      return { status: { name } };
    case "multi_select":
      return { multi_select: [{ name }] };
    default:
      throw new NotionServiceError(
        502,
        ErrorCode.NOTION_ERROR,
        `The "${property.name}" property has type ${property.type}, which cannot be saved.`,
      );
  }
}

/**
 * Every choice must exactly match an existing option of its property (option
 * names, not IDs: option IDs are only unique within a property).
 */
export function findUnknownOptions(
  schema: NotionSchema,
  request: ValidatedCreatePageRequest,
): string[] {
  const problems: string[] = [];

  for (const [field, propertyName] of Object.entries(CHOICE_PROPERTIES) as Array<
    [ChoiceField, string]
  >) {
    const property = findProperty(schema, propertyName);
    const options = (property.options ?? []).map((option) => option.name);
    const value = request[field];

    if (!options.includes(value)) {
      problems.push(
        options.length > 0
          ? `${propertyName} "${value}" is not an option. Choose one of: ${options.join(", ")}.`
          : `${propertyName} "${value}" is not an option, and the property has no options.`,
      );
    }
  }

  return problems;
}

export function buildPageProperties(
  schema: NotionSchema,
  request: ValidatedCreatePageRequest,
): Record<string, unknown> {
  const properties: Record<string, unknown> = {
    [TITLE_PROPERTY]: { title: [{ text: { content: request.title } }] },
    [LINK_PROPERTY]: { url: request.url },
  };

  for (const [field, propertyName] of Object.entries(CHOICE_PROPERTIES) as Array<
    [ChoiceField, string]
  >) {
    properties[propertyName] = choiceValue(findProperty(schema, propertyName), request[field]);
  }

  if (request.whySaved) {
    properties[WHY_SAVED_PROPERTY] = { rich_text: [{ text: { content: request.whySaved } }] };
  }

  // Rating is deliberately never included.
  return properties;
}

const UNCONFIRMED = SAVE_UNCONFIRMED_NOTE;

function createFailure(error: unknown): NotionServiceError {
  if (!(error instanceof NotionRequestError)) {
    return new NotionServiceError(
      502,
      ErrorCode.NOTION_ERROR,
      `Creating the Notion page failed. ${UNCONFIRMED}`,
    );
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
        `Notion could not find the Content Library data source, or it is not shared with the integration${detail}.`,
      );
    case "forbidden":
      return new NotionServiceError(
        502,
        ErrorCode.NOTION_ERROR,
        `The integration is not allowed to add pages to the Content Library. Make sure it has the "Insert content" capability${detail}.`,
      );
    case "invalid_request":
      return new NotionServiceError(
        502,
        ErrorCode.NOTION_ERROR,
        `Notion rejected the new page: ${error.message}${detail}`,
      );
    case "rate_limited":
      return new NotionServiceError(
        503,
        ErrorCode.RATE_LIMITED,
        `Notion's rate limit was reached, so the page was not created. Try again${error.retryAfterSeconds ? ` in ${error.retryAfterSeconds} seconds` : " shortly"}.`,
      );
    case "timeout":
      return new NotionServiceError(
        504,
        ErrorCode.NOTION_ERROR,
        `Notion did not respond in time. ${UNCONFIRMED}`,
      );
    case "unavailable":
      return new NotionServiceError(
        502,
        ErrorCode.NOTION_ERROR,
        `Notion is unavailable or the connection failed. ${UNCONFIRMED}`,
      );
    case "bad_response":
      return new NotionServiceError(
        502,
        ErrorCode.NOTION_ERROR,
        `Notion's reply could not be read. ${UNCONFIRMED}`,
      );
  }
}

export async function createContentPage(
  client: NotionClient,
  target: SchemaTarget,
  request: ValidatedCreatePageRequest,
): Promise<CreatedPage> {
  const schema = await fetchContentLibrarySchema(client, target);
  assertContract(schema, "nothing was saved");

  const unknown = findUnknownOptions(schema, request);
  if (unknown.length > 0) {
    throw new NotionServiceError(422, ErrorCode.UNKNOWN_OPTION, unknown.join(" "));
  }

  // Checked after every other validation, so allowDuplicate skips only this.
  // A failed check throws a definite error: nothing has been written yet.
  if (request.allowDuplicate !== true) {
    const { matches } = await findDuplicatePages(client, schema, request.url);
    if (matches.length > 0) {
      throw new DuplicatePageError(matches[0]!);
    }
  }

  let created: unknown;
  try {
    created = await client.post("/pages", {
      parent: { type: "data_source_id", data_source_id: schema.dataSource.id },
      properties: buildPageProperties(schema, request),
    });
  } catch (error) {
    throw createFailure(error);
  }

  const page = createdPageSchema.safeParse(created);
  if (!page.success) {
    throw new NotionServiceError(
      502,
      ErrorCode.NOTION_ERROR,
      `Notion's reply did not describe a created page. ${UNCONFIRMED}`,
    );
  }

  return { id: page.data.id, url: page.data.url };
}
