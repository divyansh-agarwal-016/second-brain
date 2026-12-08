import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { notionSchemaResponseSchema } from "@sbc/shared";
import { createApp, type NotionOptions } from "../src/app";
import { NOTION_VERSION } from "../src/services/notion/notion-client";
import { checkContract, normaliseNotionId } from "../src/services/notion/notion-schema";

/**
 * GET /api/notion/schema with a fake Notion API. No credentials, no network:
 * every Notion request goes to the injected fetch below.
 */

const API_TOKEN = "test-token";
const NOTION_TOKEN = "ntn_test_secret_never_shown";
const DATABASE_ID = "1a2b3c4d5e6f40718293a4b5c6d7e8f9";
const DATABASE_UUID = "1a2b3c4d-5e6f-4071-8293-a4b5c6d7e8f9";
const DATA_SOURCE_ID = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const OTHER_SOURCE_ID = "99999999-8888-4777-8666-555555555555";

type Route = (url: URL) => Response;

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function notionError(status: number, code: string, message: string): Response {
  return json({ object: "error", status, code, message, request_id: "req-1" }, status);
}

const option = (id: string, name: string, color = "default") => ({ id, name, color, description: null });

function contentLibraryProperties(overrides: Record<string, unknown> = {}) {
  const properties: Record<string, unknown> = {
    Title: { id: "title", name: "Title", type: "title", description: null, title: {} },
    Link: { id: "lnk", name: "Link", type: "url", description: null, url: {} },
    Type: {
      id: "typ",
      name: "Type",
      type: "select",
      description: null,
      select: { options: ["Video", "Course", "Blog", "Podcast"].map((n, i) => option(`t${i}`, n)) },
    },
    Status: {
      id: "sts",
      name: "Status",
      type: "status",
      description: null,
      status: {
        default_option: "Not started",
        options: [option("s1", "Not started", "gray"), option("s2", "In progress", "blue"), option("s3", "Done", "green")],
        groups: [
          { id: "g1", name: "To-do", color: "gray", option_ids: ["s1"] },
          { id: "g2", name: "In progress", color: "blue", option_ids: ["s2"] },
          { id: "g3", name: "Complete", color: "green", option_ids: ["s3"] },
        ],
      },
    },
    Category: {
      id: "cat",
      name: "Category",
      type: "multi_select",
      description: null,
      multi_select: { options: [option("c1", "Engineering", "purple"), option("c2", "Career")] },
    },
    "Next Action": {
      id: "nxt",
      name: "Next Action",
      type: "select",
      description: null,
      select: { options: [option("n1", "Watch"), option("n2", "Read")] },
    },
    "Why Saved?": { id: "why", name: "Why Saved?", type: "rich_text", description: null, rich_text: {} },
    Rating: {
      id: "rat",
      name: "Rating",
      type: "select",
      description: null,
      select: { options: [option("r1", "⭐"), option("r2", "⭐⭐")] },
    },
    Created: { id: "crt", name: "Created", type: "created_time", description: null, created_time: {} },
    ...overrides,
  };
  for (const [key, value] of Object.entries(properties)) {
    if (value === undefined) delete properties[key];
  }
  return properties;
}

function database(sources = [{ id: DATA_SOURCE_ID, name: "Content Library" }]) {
  return {
    object: "database",
    id: DATABASE_UUID,
    title: [{ type: "text", plain_text: "Content Library" }],
    data_sources: sources,
  };
}

function dataSource(properties = contentLibraryProperties(), id = DATA_SOURCE_ID) {
  return {
    object: "data_source",
    id,
    title: [{ type: "text", plain_text: "Content Library" }],
    properties,
  };
}

/** A fake Notion API. Unknown paths fail the test loudly. */
function fakeNotion(routes: Record<string, Route | Response | (() => never)>) {
  const calls: Array<{ url: URL; init: RequestInit | undefined }> = [];
  const fetchImpl = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    calls.push({ url, init });
    const route = routes[url.pathname];
    if (!route) {
      throw new Error(`Unexpected Notion request: ${init?.method ?? "GET"} ${url.pathname}`);
    }
    if (route instanceof Response) return route.clone();
    return (route as (url: URL) => Response)(url);
  });
  return { fetchImpl: fetchImpl as unknown as typeof fetch, calls };
}

const DB_PATH = `/v1/databases/${DATABASE_UUID}`;
const DS_PATH = `/v1/data_sources/${DATA_SOURCE_ID}`;

function happyNotion(properties = contentLibraryProperties()) {
  return fakeNotion({ [DB_PATH]: json(database()), [DS_PATH]: json(dataSource(properties)) });
}

function schemaRequest(notion: NotionOptions, token: string | null = API_TOKEN) {
  const app = createApp({ apiToken: API_TOKEN, notion });
  const req = request(app).get("/api/notion/schema");
  return token === null ? req : req.set("x-api-token", token);
}

const configured = (fetchImpl: typeof fetch, extra: Partial<NotionOptions> = {}): NotionOptions => ({
  token: NOTION_TOKEN,
  databaseId: DATABASE_ID,
  fetchImpl,
  ...extra,
});

function expectNoSecret(body: unknown) {
  expect(JSON.stringify(body)).not.toContain(NOTION_TOKEN);
}

describe("GET /api/notion/schema: success", () => {
  it("returns the data source's real schema and a valid contract", async () => {
    const { fetchImpl } = happyNotion();

    const response = await schemaRequest(configured(fetchImpl));

    expect(response.status).toBe(200);
    expect(notionSchemaResponseSchema.safeParse(response.body).success).toBe(true);
    const { schema } = response.body;
    expect(schema.notionVersion).toBe("2026-12-01");
    expect(schema.database).toEqual({ id: DATABASE_UUID, title: "Content Library" });
    expect(schema.dataSource).toEqual({ id: DATA_SOURCE_ID, name: "Content Library" });
    expect(schema.contract.valid).toBe(true);
    expect(schema.contract.checks.map((c: { name: string; status: string }) => [c.name, c.status])).toEqual([
      ["Title", "ok"],
      ["Link", "ok"],
      ["Type", "ok"],
      ["Status", "ok"],
      ["Category", "ok"],
      ["Next Action", "ok"],
      ["Why Saved?", "ok"],
      ["Rating", "ok"],
    ]);
  });

  it("returns select, multi-select and status options, and status groups", async () => {
    const { fetchImpl } = happyNotion();

    const { body } = await schemaRequest(configured(fetchImpl));
    const byName = Object.fromEntries(
      body.schema.properties.map((p: { name: string }) => [p.name, p]),
    );

    expect(byName.Type.options.map((o: { name: string }) => o.name)).toEqual(["Video", "Course", "Blog", "Podcast"]);
    expect(byName.Category).toMatchObject({
      type: "multi_select",
      options: [{ id: "c1", name: "Engineering", color: "purple" }, { id: "c2", name: "Career", color: "default" }],
    });
    expect(byName.Status.options.map((o: { name: string }) => o.name)).toEqual(["Not started", "In progress", "Done"]);
    expect(byName.Status.groups).toEqual([
      { name: "To-do", optionNames: ["Not started"] },
      { name: "In progress", optionNames: ["In progress"] },
      { name: "Complete", optionNames: ["Done"] },
    ]);
    // Types without options carry none; extra properties are still reported.
    expect(byName.Link).toEqual({ id: "lnk", name: "Link", type: "url" });
    expect(byName.Created.type).toBe("created_time");
  });

  it("makes only authenticated, version-pinned GET requests", async () => {
    const { fetchImpl, calls } = happyNotion();

    await schemaRequest(configured(fetchImpl));

    expect(calls.map((c) => c.url.href)).toEqual([
      `https://api.notion.com${DB_PATH}`,
      `https://api.notion.com${DS_PATH}`,
    ]);
    for (const { init } of calls) {
      expect(init?.method).toBe("GET");
      expect(init?.body).toBeUndefined();
      expect(init?.redirect).toBe("error");
      expect(init?.signal).toBeInstanceOf(AbortSignal);
      expect(init?.headers).toMatchObject({
        Authorization: `Bearer ${NOTION_TOKEN}`,
        "Notion-Version": NOTION_VERSION,
      });
    }
  });

  it("accepts the database's Notion URL as NOTION_DATABASE_ID", async () => {
    const { fetchImpl } = happyNotion();

    const response = await schemaRequest(
      configured(fetchImpl, {
        databaseId: `https://www.notion.so/myspace/Content-Library-${DATABASE_ID}?v=0123456789abcdef0123456789abcdef`,
      }),
    );

    expect(response.status).toBe(200);
  });

  it("uses NOTION_DATA_SOURCE_ID when the database has several data sources", async () => {
    const { fetchImpl, calls } = fakeNotion({
      [DB_PATH]: json(
        database([
          { id: OTHER_SOURCE_ID, name: "Archive" },
          { id: DATA_SOURCE_ID, name: "Content Library" },
        ]),
      ),
      [DS_PATH]: json(dataSource()),
    });

    const response = await schemaRequest(configured(fetchImpl, { dataSourceId: DATA_SOURCE_ID.replace(/-/g, "") }));

    expect(response.status).toBe(200);
    expect(calls[1]!.url.pathname).toBe(DS_PATH);
  });
});

describe("GET /api/notion/schema: authentication and configuration", () => {
  it("requires the backend API token and contacts Notion only after it", async () => {
    const { fetchImpl } = happyNotion();

    const response = await schemaRequest(configured(fetchImpl), null);

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("UNAUTHORIZED");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("reports every missing setting without contacting Notion", async () => {
    const { fetchImpl } = happyNotion();

    const response = await schemaRequest({ fetchImpl });

    expect(response.status).toBe(503);
    expect(response.body).toEqual({
      ok: false,
      error: {
        code: "NOTION_ERROR",
        message:
          "Notion is not configured. Set NOTION_TOKEN and NOTION_DATABASE_ID in the backend's environment variables (backend/.env when running locally) and restart the backend.",
      },
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("reports a missing database ID", async () => {
    const { fetchImpl } = happyNotion();

    const response = await schemaRequest({ token: NOTION_TOKEN, fetchImpl });

    expect(response.status).toBe(503);
    expect(response.body.error.message).toContain("Set NOTION_DATABASE_ID");
    expect(response.body.error.message).not.toContain("NOTION_TOKEN");
    expectNoSecret(response.body);
  });

  it.each(["not-an-id", "1234", "https://www.notion.so/myspace/Content-Library"])(
    "rejects the malformed database ID %j without contacting Notion",
    async (databaseId) => {
      const { fetchImpl } = happyNotion();

      const response = await schemaRequest(configured(fetchImpl, { databaseId }));

      expect(response.status).toBe(503);
      expect(response.body.error.message).toBe("NOTION_DATABASE_ID is not a valid Notion database ID or URL.");
      expect(fetchImpl).not.toHaveBeenCalled();
    },
  );

  it("rejects a malformed data source ID", async () => {
    const { fetchImpl } = happyNotion();

    const response = await schemaRequest(configured(fetchImpl, { dataSourceId: "nope" }));

    expect(response.status).toBe(503);
    expect(response.body.error.message).toBe("NOTION_DATA_SOURCE_ID is not a valid Notion ID.");
  });
});

describe("GET /api/notion/schema: Notion access errors", () => {
  it("explains invalid credentials without revealing the token", async () => {
    const { fetchImpl } = fakeNotion({
      [DB_PATH]: notionError(401, "unauthorized", "API token is invalid."),
    });

    const response = await schemaRequest(configured(fetchImpl));

    expect(response.status).toBe(502);
    expect(response.body.error).toEqual({
      code: "NOTION_ERROR",
      message: "Notion rejected the integration token. Check NOTION_TOKEN in the backend's environment variables (Notion: unauthorized).",
    });
    expectNoSecret(response.body);
  });

  it("explains a database that is missing or not shared with the integration", async () => {
    const { fetchImpl } = fakeNotion({
      [DB_PATH]: notionError(404, "object_not_found", "Could not find database."),
    });

    const response = await schemaRequest(configured(fetchImpl));

    expect(response.status).toBe(502);
    expect(response.body.error.code).toBe("NOTION_ERROR");
    expect(response.body.error.message).toMatch(/not shared with the integration/);
    expect(response.body.error.message).toMatch(/Connections/);
    expectNoSecret(response.body);
  });

  it("explains a permission failure", async () => {
    const { fetchImpl } = fakeNotion({
      [DB_PATH]: notionError(403, "restricted_resource", "Insufficient permissions."),
    });

    const response = await schemaRequest(configured(fetchImpl));

    expect(response.status).toBe(502);
    expect(response.body.error.message).toMatch(/not allowed to read this database.*Read content/);
  });

  it("explains a data source the integration cannot read", async () => {
    const { fetchImpl } = fakeNotion({
      [DB_PATH]: json(database()),
      [DS_PATH]: notionError(404, "object_not_found", "Could not find data source."),
    });

    const response = await schemaRequest(configured(fetchImpl));

    expect(response.status).toBe(502);
    expect(response.body.error.message).toMatch(/could not find the data source/);
  });

  it("explains an ID that is not a database", async () => {
    const { fetchImpl } = fakeNotion({
      [DB_PATH]: json({ object: "page", id: DATABASE_UUID }),
    });

    const response = await schemaRequest(configured(fetchImpl));

    expect(response.status).toBe(502);
    expect(response.body.error.message).toMatch(/not a page or data source ID/);
  });
});

describe("GET /api/notion/schema: data sources", () => {
  it("reports a database with no readable data source", async () => {
    const { fetchImpl, calls } = fakeNotion({ [DB_PATH]: json(database([])) });

    const response = await schemaRequest(configured(fetchImpl));

    expect(response.status).toBe(502);
    expect(response.body.error.message).toBe("The database has no data source the integration can read.");
    expect(calls).toHaveLength(1);
  });

  it("reports a database whose response has no data_sources field", async () => {
    const { fetchImpl } = fakeNotion({ [DB_PATH]: json({ object: "database", id: DATABASE_UUID }) });

    const response = await schemaRequest(configured(fetchImpl));

    expect(response.status).toBe(502);
    expect(response.body.error.message).toMatch(/no data source/);
  });

  it("asks which data source to use when there are several", async () => {
    const { fetchImpl, calls } = fakeNotion({
      [DB_PATH]: json(
        database([
          { id: DATA_SOURCE_ID, name: "Content Library" },
          { id: OTHER_SOURCE_ID, name: "Archive" },
        ]),
      ),
    });

    const response = await schemaRequest(configured(fetchImpl));

    expect(response.status).toBe(502);
    expect(response.body.error.message).toBe(
      `The database has 2 data sources. Set NOTION_DATA_SOURCE_ID to one of: "Content Library" (${DATA_SOURCE_ID}), "Archive" (${OTHER_SOURCE_ID}).`,
    );
    expect(calls).toHaveLength(1);
  });

  it("rejects a configured data source that belongs to another database", async () => {
    const { fetchImpl } = fakeNotion({ [DB_PATH]: json(database()) });

    const response = await schemaRequest(configured(fetchImpl, { dataSourceId: OTHER_SOURCE_ID }));

    expect(response.status).toBe(502);
    expect(response.body.error.message).toMatch(/does not belong to this database/);
  });
});

describe("GET /api/notion/schema: contract check", () => {
  it("reports missing properties, with hints for near matches", async () => {
    const { fetchImpl } = happyNotion(
      contentLibraryProperties({
        Title: undefined,
        Name: { id: "title", name: "Name", type: "title", title: {} },
        "Why Saved?": undefined,
        "why saved?": { id: "why", name: "why saved?", type: "rich_text", rich_text: {} },
        Rating: undefined,
      }),
    );

    const response = await schemaRequest(configured(fetchImpl));

    expect(response.status).toBe(200);
    const checks = Object.fromEntries(
      response.body.schema.contract.checks.map((c: { name: string }) => [c.name, c]),
    );
    expect(response.body.schema.contract.valid).toBe(false);
    expect(checks.Title).toMatchObject({
      status: "missing",
      actualType: null,
      message: 'Not found. The title property is named "Name".',
    });
    expect(checks["Why Saved?"].message).toBe(
      'Not found. A property named "why saved?" exists; names must match exactly.',
    );
    expect(checks.Rating.message).toBe("Not found in the data source.");
    expect(checks.Link.status).toBe("ok");
  });

  it("reports unexpected property types", async () => {
    const { fetchImpl } = happyNotion(
      contentLibraryProperties({
        Link: { id: "lnk", name: "Link", type: "rich_text", rich_text: {} },
        Type: { id: "typ", name: "Type", type: "multi_select", multi_select: { options: [] } },
      }),
    );

    const response = await schemaRequest(configured(fetchImpl));

    expect(response.status).toBe(200);
    const checks = Object.fromEntries(
      response.body.schema.contract.checks.map((c: { name: string }) => [c.name, c]),
    );
    expect(response.body.schema.contract.valid).toBe(false);
    expect(checks.Link).toMatchObject({
      status: "unexpected_type",
      actualType: "rich_text",
      message: "Type is rich_text; expected url.",
    });
    expect(checks.Type).toMatchObject({ status: "unexpected_type", actualType: "multi_select" });
  });

  it("accepts every documented alternative type", () => {
    const result = checkContract([
      { id: "1", name: "Title", type: "title" },
      { id: "2", name: "Link", type: "url" },
      { id: "3", name: "Type", type: "select" },
      { id: "4", name: "Status", type: "select" },
      { id: "5", name: "Category", type: "select" },
      { id: "6", name: "Next Action", type: "status" },
      { id: "7", name: "Why Saved?", type: "rich_text" },
      { id: "8", name: "Rating", type: "number" },
    ]);

    expect(result.valid).toBe(true);
  });
});

describe("GET /api/notion/schema: Notion API failures", () => {
  it("maps a rate limit to RATE_LIMITED with the retry delay", async () => {
    const { fetchImpl } = fakeNotion({
      [DB_PATH]: json({ object: "error", code: "rate_limited", message: "Slow down." }, 429, { "retry-after": "30" }),
    });

    const response = await schemaRequest(configured(fetchImpl));

    expect(response.status).toBe(503);
    expect(response.body.error).toEqual({
      code: "RATE_LIMITED",
      message: "Notion's rate limit was reached. Try again in 30 seconds.",
    });
  });

  it.each([
    ["a Notion server error", () => notionError(500, "internal_server_error", "Oops"), /unavailable or did not respond/],
    ["a gateway timeout", () => notionError(504, "gateway_timeout", "Timeout"), /unavailable or did not respond/],
    ["invalid JSON", () => new Response("<html>", { status: 200 }), /unreadable response/],
    ["a validation error", () => notionError(400, "validation_error", "path failed validation"), /rejected the request for the database: path failed validation \(Notion: validation_error\)/],
  ])("maps %s to 502 NOTION_ERROR", async (_label, respond, message) => {
    const { fetchImpl } = fakeNotion({ [DB_PATH]: respond });

    const response = await schemaRequest(configured(fetchImpl));

    expect(response.status).toBe(502);
    expect(response.body.error.code).toBe("NOTION_ERROR");
    expect(response.body.error.message).toMatch(message);
    expectNoSecret(response.body);
  });

  it("maps a network failure to 502", async () => {
    const { fetchImpl } = fakeNotion({
      [DB_PATH]: () => {
        throw new TypeError("fetch failed");
      },
    });

    const response = await schemaRequest(configured(fetchImpl));

    expect(response.status).toBe(502);
    expect(response.body.error.message).toBe("Notion is unavailable or did not respond while reading the database.");
  });

  it("maps a malformed data source to 502", async () => {
    const { fetchImpl } = fakeNotion({
      [DB_PATH]: json(database()),
      [DS_PATH]: json({ object: "data_source", id: DATA_SOURCE_ID, properties: "nope" }),
    });

    const response = await schemaRequest(configured(fetchImpl));

    expect(response.status).toBe(502);
    expect(response.body.error.message).toBe("Notion returned an unexpected data source object.");
  });
});

describe("normaliseNotionId", () => {
  it.each([
    [DATABASE_ID, DATABASE_UUID],
    [DATABASE_UUID, DATABASE_UUID],
    [DATABASE_ID.toUpperCase(), DATABASE_UUID],
    [`  ${DATABASE_ID}  `, DATABASE_UUID],
    [`https://www.notion.so/${DATABASE_ID}`, DATABASE_UUID],
    [`https://www.notion.so/space/Content-Library-${DATABASE_ID}?v=ffffffffffffffffffffffffffffffff`, DATABASE_UUID],
    // A slug ending in hex-like letters must not shift the ID.
    [`https://www.notion.so/space/Reading-Feed-${DATABASE_ID}`, DATABASE_UUID],
  ])("normalises %s", (input, expected) => {
    expect(normaliseNotionId(input)).toBe(expected);
  });

  it.each(["", "   ", "abc", `${DATABASE_ID}0`, "javascript:alert(1)", "https://www.notion.so/space/Content-Library"])(
    "rejects %j",
    (input) => {
      expect(normaliseNotionId(input)).toBeNull();
    },
  );
});
