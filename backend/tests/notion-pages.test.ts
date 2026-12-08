import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { createPageResponseSchema } from "@sbc/shared";
import { createApp, type NotionOptions } from "../src/app";
import { NOTION_VERSION } from "../src/services/notion/notion-client";

/**
 * POST /api/pages with a fake Notion API. No credentials and no network: every
 * Notion request goes to the injected fetch. The fake schema mirrors the real
 * Content Library as discovered on 6 December 2026.
 */

const API_TOKEN = "test-token";
const NOTION_TOKEN = "ntn_test_secret_never_shown";
const DATABASE_UUID = "0f1e2d3c-4b5a-4697-8877-665544332211";
const DATA_SOURCE_ID = "5a4bf359-6d2d-8363-83d4-07c8d520290a";
const PAGE_ID = "11111111-2222-4333-8444-555555555555";
const PAGE_URL = "https://www.notion.so/Test-page-11111111222243338444555555555555";

const DB_PATH = `/v1/databases/${DATABASE_UUID}`;
const DS_PATH = `/v1/data_sources/${DATA_SOURCE_ID}`;
const PAGES_PATH = "/v1/pages";
const QUERY_PATH = `${DS_PATH}/query`;

type Handler = (url: URL, init: RequestInit | undefined) => Response;

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function notionError(status: number, code: string, message: string): Response {
  return json({ object: "error", status, code, message, request_id: "req-1" }, status);
}

const select = (id: string, name: string, options: string[]) => ({
  id,
  name,
  type: "select",
  select: { options: options.map((option, i) => ({ id: `${id}-${i}`, name: option, color: "default" })) },
});

function realProperties(overrides: Record<string, unknown> = {}) {
  const properties: Record<string, unknown> = {
    Title: { id: "title", name: "Title", type: "title", title: {} },
    Link: { id: "lnk", name: "Link", type: "url", url: {} },
    Type: select("typ", "Type", ["Video", "Podcast", "Blog", "Book", "Course"]),
    Status: select("sts", "Status", ["Later", "Current", "Done"]),
    Category: select("cat", "Category", ["Tech", "Non-Tech"]),
    "Next Action": select("nxt", "Next Action", [
      "Read & Summarize",
      "Implement/Build Project",
      "Watch & Summarize",
      "Notes in Obsidian",
      "Listen & Summarize",
    ]),
    "Why Saved?": { id: "why", name: "Why Saved?", type: "rich_text", rich_text: {} },
    Rating: select("rat", "Rating", ["⭐⭐⭐⭐", "⭐⭐⭐", "⭐⭐", "⭐"]),
    ...overrides,
  };
  for (const [key, value] of Object.entries(properties)) {
    if (value === undefined) delete properties[key];
  }
  return properties;
}

const databaseBody = {
  object: "database",
  id: DATABASE_UUID,
  title: [{ plain_text: "Content Library" }],
  data_sources: [{ id: DATA_SOURCE_ID, name: "Content Library" }],
};

const dataSourceBody = (properties = realProperties()) => ({
  object: "data_source",
  id: DATA_SOURCE_ID,
  title: [{ plain_text: "Content Library" }],
  properties,
});

const createdPage = { object: "page", id: PAGE_ID, url: PAGE_URL, properties: {} };

const emptyQuery = { object: "list", results: [], has_more: false, next_cursor: null };

/** A fake Notion API keyed by "METHOD path". Unknown requests fail loudly. */
function fakeNotion(overrides: Record<string, Handler> = {}) {
  const routes: Record<string, Handler> = {
    [`GET ${DB_PATH}`]: () => json(databaseBody),
    [`GET ${DS_PATH}`]: () => json(dataSourceBody()),
    // The duplicate check's read-only query; by default nothing matches.
    [`POST ${QUERY_PATH}`]: () => json(emptyQuery),
    [`POST ${PAGES_PATH}`]: () => json(createdPage),
    ...overrides,
  };
  const calls: Array<{ method: string; path: string; init: RequestInit | undefined }> = [];

  const fetchImpl = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    calls.push({ method, path: url.pathname, init });
    const handler = routes[`${method} ${url.pathname}`];
    if (!handler) {
      throw new Error(`Unexpected Notion request: ${method} ${url.pathname}`);
    }
    return handler(url, init);
  });

  const creates = () => calls.filter((call) => call.method === "POST" && call.path === PAGES_PATH);
  const sentPage = () => JSON.parse(String(creates()[0]!.init!.body)) as Record<string, any>;

  return { fetchImpl: fetchImpl as unknown as typeof fetch, calls, creates, sentPage };
}

const validRequest = {
  title: "Second Brain Capture test page",
  url: "https://example.com/articles/test",
  type: "Blog",
  status: "Later",
  category: "Tech",
  nextAction: "Read & Summarize",
  whySaved: "Checking the save endpoint.",
};

function save(body: unknown, notion: NotionOptions, token: string | null = API_TOKEN) {
  const app = createApp({ apiToken: API_TOKEN, notion });
  let req = request(app).post("/api/pages");
  if (token !== null) req = req.set("x-api-token", token);
  return req.send(body as object);
}

const configured = (fetchImpl: typeof fetch): NotionOptions => ({
  token: NOTION_TOKEN,
  databaseId: DATABASE_UUID.replace(/-/g, ""),
  fetchImpl,
});

let consoleSpies: MockInstance[] = [];

beforeEach(() => {
  consoleSpies = (["log", "info", "warn", "error", "debug"] as const).map((method) =>
    vi.spyOn(console, method).mockImplementation(() => {}),
  );
});

afterEach(() => {
  // The Notion token must never reach the logs.
  for (const spy of consoleSpies) {
    for (const args of spy.mock.calls) {
      expect(JSON.stringify(args.map(String))).not.toContain(NOTION_TOKEN);
    }
  }
  vi.restoreAllMocks();
});

function expectNoSecret(body: unknown) {
  expect(JSON.stringify(body)).not.toContain(NOTION_TOKEN);
}

describe("POST /api/pages: success", () => {
  it("creates a page and returns its ID and URL", async () => {
    const notion = fakeNotion();

    const response = await save(validRequest, configured(notion.fetchImpl));

    expect(response.status).toBe(201);
    expect(response.body).toEqual({ ok: true, created: true, page: { id: PAGE_ID, url: PAGE_URL } });
    expect(createPageResponseSchema.safeParse(response.body).success).toBe(true);
    expect(notion.creates()).toHaveLength(1);
  });

  it("reads the live schema, checks for duplicates, then creates exactly one page", async () => {
    const notion = fakeNotion();

    await save(validRequest, configured(notion.fetchImpl));

    expect(notion.calls.map((call) => `${call.method} ${call.path}`)).toEqual([
      `GET ${DB_PATH}`,
      `GET ${DS_PATH}`,
      `POST ${QUERY_PATH}`,
      `POST ${PAGES_PATH}`,
    ]);
  });

  it("creates the page under the data source parent", async () => {
    const notion = fakeNotion();

    await save(validRequest, configured(notion.fetchImpl));

    expect(notion.sentPage().parent).toEqual({ type: "data_source_id", data_source_id: DATA_SOURCE_ID });
  });

  it("maps every field to its Notion property", async () => {
    const notion = fakeNotion();

    await save(validRequest, configured(notion.fetchImpl));

    expect(notion.sentPage().properties).toEqual({
      Title: { title: [{ text: { content: "Second Brain Capture test page" } }] },
      Link: { url: "https://example.com/articles/test" },
      Type: { select: { name: "Blog" } },
      Status: { select: { name: "Later" } },
      Category: { select: { name: "Tech" } },
      "Next Action": { select: { name: "Read & Summarize" } },
      "Why Saved?": { rich_text: [{ text: { content: "Checking the save endpoint." } }] },
    });
  });

  it("selects options by name, never by option ID", async () => {
    const notion = fakeNotion();

    await save(validRequest, configured(notion.fetchImpl));

    const { properties } = notion.sentPage();
    for (const name of ["Type", "Status", "Category", "Next Action"]) {
      expect(Object.keys(properties[name].select)).toEqual(["name"]);
    }
  });

  it("never includes Rating", async () => {
    const notion = fakeNotion();

    await save(validRequest, configured(notion.fetchImpl));

    expect(notion.sentPage().properties).not.toHaveProperty("Rating");
  });

  it("omits Why Saved? when it is missing or blank", async () => {
    for (const whySaved of [undefined, "", "   "]) {
      const notion = fakeNotion();
      const response = await save({ ...validRequest, whySaved }, configured(notion.fetchImpl));

      expect(response.status).toBe(201);
      expect(notion.sentPage().properties).not.toHaveProperty("Why Saved?");
    }
  });

  it("trims text fields before saving", async () => {
    const notion = fakeNotion();

    await save(
      { ...validRequest, title: "  Spaced title  ", url: " https://example.com/x ", type: " Video " },
      configured(notion.fetchImpl),
    );

    const { properties } = notion.sentPage();
    expect(properties.Title.title[0].text.content).toBe("Spaced title");
    expect(properties.Link.url).toBe("https://example.com/x");
    expect(properties.Type.select.name).toBe("Video");
  });

  it("accepts options with emoji, ampersands and slashes exactly as named", async () => {
    const notion = fakeNotion();

    const response = await save(
      { ...validRequest, nextAction: "Implement/Build Project", category: "Non-Tech" },
      configured(notion.fetchImpl),
    );

    expect(response.status).toBe(201);
    expect(notion.sentPage().properties["Next Action"]).toEqual({ select: { name: "Implement/Build Project" } });
  });

  it("creates a new page for each request, even with identical content", async () => {
    const notion = fakeNotion();
    const options = configured(notion.fetchImpl);

    await save(validRequest, options);
    await save(validRequest, options);

    expect(notion.creates()).toHaveLength(2);
    expect(notion.calls.every((call) => call.method === "GET" || call.method === "POST")).toBe(true);
  });

  it("sends an authenticated, version-pinned JSON request", async () => {
    const notion = fakeNotion();

    await save(validRequest, configured(notion.fetchImpl));

    const init = notion.creates()[0]!.init!;
    expect(init.headers).toMatchObject({
      Authorization: `Bearer ${NOTION_TOKEN}`,
      "Notion-Version": NOTION_VERSION,
      "Content-Type": "application/json",
    });
    expect(init.redirect).toBe("error");
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });
});

describe("POST /api/pages: request validation (Notion never contacted)", () => {
  it("requires the backend API token", async () => {
    const notion = fakeNotion();

    const response = await save(validRequest, configured(notion.fetchImpl), null);

    expect(response.status).toBe(401);
    expect(notion.calls).toHaveLength(0);
  });

  it.each(["title", "url", "type", "status", "category", "nextAction"])(
    "rejects a missing %s",
    async (field) => {
      const notion = fakeNotion();
      const body: Record<string, unknown> = { ...validRequest };
      delete body[field];

      const response = await save(body, configured(notion.fetchImpl));

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe("VALIDATION");
      expect(response.body.error.message).toContain(`${field}:`);
      expect(notion.calls).toHaveLength(0);
    },
  );

  it.each(["title", "type", "status", "category", "nextAction"])("rejects a blank %s", async (field) => {
    const notion = fakeNotion();

    const response = await save({ ...validRequest, [field]: "   " }, configured(notion.fetchImpl));

    expect(response.status).toBe(400);
    expect(response.body.error.message).toContain(`${field}: required.`);
    expect(notion.calls).toHaveLength(0);
  });

  it.each([
    "example.com/article",
    "not a url",
    "javascript:alert(1)",
    "ftp://example.com/file",
    "file:///etc/passwd",
    "chrome://settings",
    "https://",
  ])("rejects the invalid URL %j", async (url) => {
    const notion = fakeNotion();

    const response = await save({ ...validRequest, url }, configured(notion.fetchImpl));

    expect(response.status).toBe(400);
    expect(response.body.error.message).toContain("url: must be a complete http:// or https:// URL.");
    expect(notion.calls).toHaveLength(0);
  });

  it("rejects a Rating field", async () => {
    const notion = fakeNotion();

    const response = await save({ ...validRequest, rating: "⭐⭐⭐" }, configured(notion.fetchImpl));

    expect(response.status).toBe(400);
    expect(response.body.error.message).toContain("Unexpected field: rating.");
    expect(notion.calls).toHaveLength(0);
  });

  it("rejects other unexpected fields, such as a page parent", async () => {
    const notion = fakeNotion();

    const response = await save(
      { ...validRequest, parent: { page_id: "x" }, properties: {} },
      configured(notion.fetchImpl),
    );

    expect(response.status).toBe(400);
    expect(response.body.error.message).toContain("Unexpected fields: parent, properties.");
    expect(notion.calls).toHaveLength(0);
  });

  it.each([
    ["a non-string title", { title: 42 }],
    ["an array type", { type: ["Blog"] }],
    ["a null category", { category: null }],
    ["a non-string whySaved", { whySaved: { text: "x" } }],
    ["an over-long title", { title: "x".repeat(2001) }],
    ["an over-long whySaved", { whySaved: "x".repeat(2001) }],
  ])("rejects %s", async (_label, change) => {
    const notion = fakeNotion();

    const response = await save({ ...validRequest, ...change }, configured(notion.fetchImpl));

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION");
    expect(notion.calls).toHaveLength(0);
  });

  it("rejects a body that is not an object", async () => {
    const notion = fakeNotion();

    const response = await save([validRequest], configured(notion.fetchImpl));

    expect(response.status).toBe(400);
    expect(notion.calls).toHaveLength(0);
  });
});

describe("POST /api/pages: live option validation", () => {
  it.each([
    ["type", "Shorts", 'Type "Shorts" is not an option. Choose one of: Video, Podcast, Blog, Book, Course.'],
    ["status", "In progress", 'Status "In progress" is not an option. Choose one of: Later, Current, Done.'],
    ["category", "Science", 'Category "Science" is not an option. Choose one of: Tech, Non-Tech.'],
    ["nextAction", "Skim", 'Next Action "Skim" is not an option.'],
  ])("rejects an unknown %s with 422 UNKNOWN_OPTION and creates nothing", async (field, value, message) => {
    const notion = fakeNotion();

    const response = await save({ ...validRequest, [field]: value }, configured(notion.fetchImpl));

    expect(response.status).toBe(422);
    expect(response.body.error.code).toBe("UNKNOWN_OPTION");
    expect(response.body.error.message).toContain(message);
    expect(notion.creates()).toHaveLength(0);
  });

  it("matches option names exactly, including case", async () => {
    const notion = fakeNotion();

    const response = await save({ ...validRequest, type: "blog", category: "tech" }, configured(notion.fetchImpl));

    expect(response.status).toBe(422);
    expect(response.body.error.message).toContain('Type "blog"');
    expect(response.body.error.message).toContain('Category "tech"');
    expect(notion.creates()).toHaveLength(0);
  });

  it("does not accept an option that belongs to a different property", async () => {
    const notion = fakeNotion();

    const response = await save({ ...validRequest, status: "Video" }, configured(notion.fetchImpl));

    expect(response.status).toBe(422);
    expect(notion.creates()).toHaveLength(0);
  });

  it("uses the options Notion returns now, not a fixed list", async () => {
    const notion = fakeNotion({
      [`GET ${DS_PATH}`]: () =>
        json(dataSourceBody(realProperties({ Status: select("sts", "Status", ["Later", "Current", "Done", "Archived"]) }))),
    });

    const response = await save({ ...validRequest, status: "Archived" }, configured(notion.fetchImpl));

    expect(response.status).toBe(201);
    expect(notion.sentPage().properties.Status).toEqual({ select: { name: "Archived" } });
  });

  it("refuses to save when the database no longer matches the contract", async () => {
    const notion = fakeNotion({
      [`GET ${DS_PATH}`]: () =>
        json(dataSourceBody(realProperties({ Link: { id: "lnk", name: "Link", type: "rich_text", rich_text: {} } }))),
    });

    const response = await save(validRequest, configured(notion.fetchImpl));

    expect(response.status).toBe(502);
    expect(response.body.error.code).toBe("NOTION_ERROR");
    expect(response.body.error.message).toContain("no longer matches");
    expect(response.body.error.message).toContain("Link: Type is rich_text; expected url.");
    expect(notion.creates()).toHaveLength(0);
  });

  it("writes Notion status and multi-select properties in their own shapes", async () => {
    const notion = fakeNotion({
      [`GET ${DS_PATH}`]: () =>
        json(
          dataSourceBody(
            realProperties({
              Status: {
                id: "sts",
                name: "Status",
                type: "status",
                status: { options: [{ id: "s1", name: "Later", color: "gray" }], groups: [] },
              },
              Category: {
                id: "cat",
                name: "Category",
                type: "multi_select",
                multi_select: { options: [{ id: "c1", name: "Tech", color: "red" }] },
              },
            }),
          ),
        ),
    });

    await save(validRequest, configured(notion.fetchImpl));

    const { properties } = notion.sentPage();
    expect(properties.Status).toEqual({ status: { name: "Later" } });
    expect(properties.Category).toEqual({ multi_select: [{ name: "Tech" }] });
  });
});

describe("POST /api/pages: configuration", () => {
  it("reports missing Notion settings without contacting Notion", async () => {
    const notion = fakeNotion();

    const response = await save(validRequest, { fetchImpl: notion.fetchImpl });

    expect(response.status).toBe(503);
    expect(response.body.error).toEqual({
      code: "NOTION_ERROR",
      message: "Notion is not configured. Set NOTION_TOKEN and NOTION_DATABASE_ID in the backend's environment variables (backend/.env when running locally) and restart the backend.",
    });
    expect(notion.calls).toHaveLength(0);
  });

  it("validates the request before checking configuration", async () => {
    const response = await save({ ...validRequest, url: "nope" }, {});

    expect(response.status).toBe(400);
  });
});

describe("POST /api/pages: Notion errors", () => {
  it("explains invalid credentials without revealing the token", async () => {
    const notion = fakeNotion({
      [`GET ${DB_PATH}`]: () => notionError(401, "unauthorized", "API token is invalid."),
    });

    const response = await save(validRequest, configured(notion.fetchImpl));

    expect(response.status).toBe(502);
    expect(response.body.error.message).toContain("Notion rejected the integration token");
    expectNoSecret(response.body);
    expect(notion.creates()).toHaveLength(0);
  });

  it("explains a database that is not shared with the integration", async () => {
    const notion = fakeNotion({
      [`GET ${DB_PATH}`]: () => notionError(404, "object_not_found", "Could not find database."),
    });

    const response = await save(validRequest, configured(notion.fetchImpl));

    expect(response.status).toBe(502);
    expect(response.body.error.message).toMatch(/not shared with the integration/);
    expect(notion.creates()).toHaveLength(0);
  });

  it("explains a missing insert permission", async () => {
    const notion = fakeNotion({
      [`POST ${PAGES_PATH}`]: () => notionError(403, "restricted_resource", "Insufficient permissions."),
    });

    const response = await save(validRequest, configured(notion.fetchImpl));

    expect(response.status).toBe(502);
    expect(response.body.error.message).toMatch(/not allowed to add pages.*Insert content/);
  });

  it("explains a data source that disappeared before the write", async () => {
    const notion = fakeNotion({
      [`POST ${PAGES_PATH}`]: () => notionError(404, "object_not_found", "Could not find data source."),
    });

    const response = await save(validRequest, configured(notion.fetchImpl));

    expect(response.status).toBe(502);
    expect(response.body.error.message).toMatch(/could not find the Content Library data source/);
  });

  it("reports Notion's validation error for the page", async () => {
    const notion = fakeNotion({
      [`POST ${PAGES_PATH}`]: () =>
        notionError(400, "validation_error", "body.properties.Link.url should be shorter than 2000."),
    });

    const response = await save(validRequest, configured(notion.fetchImpl));

    expect(response.status).toBe(502);
    expect(response.body.error).toEqual({
      code: "NOTION_ERROR",
      message:
        "Notion rejected the new page: body.properties.Link.url should be shorter than 2000. (Notion: validation_error)",
    });
  });

  it("maps a rate limit on create to 503 RATE_LIMITED", async () => {
    const notion = fakeNotion({
      [`POST ${PAGES_PATH}`]: () =>
        json({ object: "error", code: "rate_limited", message: "Slow down." }, 429, { "retry-after": "12" }),
    });

    const response = await save(validRequest, configured(notion.fetchImpl));

    expect(response.status).toBe(503);
    expect(response.body.error).toEqual({
      code: "RATE_LIMITED",
      message: "Notion's rate limit was reached, so the page was not created. Try again in 12 seconds.",
    });
  });

  it("maps a rate limit while reading the schema to 503 RATE_LIMITED", async () => {
    const notion = fakeNotion({
      [`GET ${DS_PATH}`]: () => json({ object: "error", code: "rate_limited", message: "Slow down." }, 429),
    });

    const response = await save(validRequest, configured(notion.fetchImpl));

    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe("RATE_LIMITED");
    expect(notion.creates()).toHaveLength(0);
  });

  it("maps a Notion server error to 502 and warns the page may exist", async () => {
    const notion = fakeNotion({
      [`POST ${PAGES_PATH}`]: () => notionError(500, "internal_server_error", "Oops"),
    });

    const response = await save(validRequest, configured(notion.fetchImpl));

    expect(response.status).toBe(502);
    expect(response.body.error.message).toContain("check the Content Library before saving again");
  });

  it("maps a timeout to 504, warns the page may exist, and does not retry", async () => {
    const notion = fakeNotion({
      [`POST ${PAGES_PATH}`]: () => {
        throw new DOMException("The operation timed out.", "TimeoutError");
      },
    });

    const response = await save(validRequest, configured(notion.fetchImpl));

    expect(response.status).toBe(504);
    expect(response.body.error).toEqual({
      code: "NOTION_ERROR",
      message: "Notion did not respond in time. It may still have been created: check the Content Library before saving again.",
    });
    expect(notion.creates()).toHaveLength(1);
  });

  it("maps a network failure to 502 and does not retry", async () => {
    const notion = fakeNotion({
      [`POST ${PAGES_PATH}`]: () => {
        throw new TypeError("fetch failed");
      },
    });

    const response = await save(validRequest, configured(notion.fetchImpl));

    expect(response.status).toBe(502);
    expect(response.body.error.message).toContain("connection failed");
    expect(notion.creates()).toHaveLength(1);
  });

  it("maps a network failure while reading the schema to 502, without creating", async () => {
    const notion = fakeNotion({
      [`GET ${DB_PATH}`]: () => {
        throw new TypeError("fetch failed");
      },
    });

    const response = await save(validRequest, configured(notion.fetchImpl));

    expect(response.status).toBe(502);
    expect(notion.creates()).toHaveLength(0);
  });

  it.each([
    ["invalid JSON", () => new Response("<html>", { status: 200 })],
    ["a non-page object", () => json({ object: "database", id: PAGE_ID, url: PAGE_URL })],
    ["a page without an ID", () => json({ object: "page", url: PAGE_URL })],
  ])("does not report success when Notion returns %s", async (_label, respond) => {
    const notion = fakeNotion({ [`POST ${PAGES_PATH}`]: respond });

    const response = await save(validRequest, configured(notion.fetchImpl));

    expect(response.status).toBe(502);
    expect(response.body.ok).toBe(false);
    expect(response.body.error.message).toContain("check the Content Library before saving again");
    expectNoSecret(response.body);
  });
});
