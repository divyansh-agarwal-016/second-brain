import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import {
  apiErrorSchema,
  createPageResponseSchema,
  duplicateCheckResponseSchema,
  SAVE_UNCONFIRMED_NOTE,
} from "@sbc/shared";
import { createApp, type NotionOptions } from "../src/app";
import { candidateFilter } from "../src/services/notion/notion-duplicates";

/**
 * Duplicate detection with a fake Notion API: POST /api/check-duplicate and the
 * duplicate guard in POST /api/pages. No credentials and no network.
 *
 * The fake data source applies the query's Link `contains` filters, paginates,
 * and, like Notion 2026-12-01, returns only the title unless filter_properties
 * names other properties. It never returns trashed pages (Notion's default).
 */

const API_TOKEN = "test-token";
const NOTION_TOKEN = "ntn_test_secret_never_shown";
const DATABASE_UUID = "0f1e2d3c-4b5a-4697-8877-665544332211";
const DATA_SOURCE_ID = "5a4bf359-6d2d-8363-83d4-07c8d520290a";
const NEW_PAGE_ID = "99999999-2222-4333-8444-555555555555";

const DB_PATH = `/v1/databases/${DATABASE_UUID}`;
const DS_PATH = `/v1/data_sources/${DATA_SOURCE_ID}`;
const QUERY_PATH = `${DS_PATH}/query`;
const PAGES_PATH = "/v1/pages";

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function notionError(status: number, code: string, message: string, headers = {}): Response {
  return json({ object: "error", status, code, message, request_id: "req-1" }, status, headers);
}

const select = (id: string, name: string, options: string[]) => ({
  id,
  name,
  type: "select",
  select: { options: options.map((option, i) => ({ id: `${id}-${i}`, name: option, color: "default" })) },
});

const properties = {
  Title: { id: "title", name: "Title", type: "title", title: {} },
  Link: { id: "lnk", name: "Link", type: "url", url: {} },
  Type: select("typ", "Type", ["Video", "Podcast", "Blog", "Paper", "Book", "Course", "Article"]),
  Status: select("sts", "Status", ["Later", "Current", "Done"]),
  Category: select("cat", "Category", ["Tech", "Non-Tech"]),
  "Next Action": select("nxt", "Next Action", ["Read & Summarize", "Watch & Summarize"]),
  "Why Saved?": { id: "why", name: "Why Saved?", type: "rich_text", rich_text: {} },
  Rating: select("rat", "Rating", ["⭐⭐", "⭐"]),
};

const databaseBody = {
  object: "database",
  id: DATABASE_UUID,
  title: [{ plain_text: "Content Library" }],
  data_sources: [{ id: DATA_SOURCE_ID, name: "Content Library" }],
};

interface LibraryPage {
  id: string;
  title: string;
  link: string | null;
  created: string;
}

let nextId = 1;
function libraryPage(link: string | null, title = "Saved page", created = "2026-12-01T10:00:00.000Z"): LibraryPage {
  const n = String(nextId++).padStart(12, "0");
  return { id: `aaaaaaaa-bbbb-4ccc-8ddd-${n}`, title, link, created };
}

const notionUrl = (page: LibraryPage) => `https://www.notion.so/${page.id.replace(/-/g, "")}`;

type Filter = { property: string; url: { contains: string } } | { and: Filter[] };

function matches(filter: Filter, page: LibraryPage): boolean {
  if ("and" in filter) return filter.and.every((part) => matches(part, page));
  if (filter.property !== "Link") throw new Error(`Unexpected filter property ${filter.property}`);
  return page.link !== null && page.link.includes(filter.url.contains);
}

function pageObject(page: LibraryPage, wanted: string[]) {
  const all: Record<string, unknown> = {
    Title: { id: "title", type: "title", title: [{ type: "text", plain_text: page.title }] },
    Link: { id: "lnk", type: "url", url: page.link },
  };
  // 2026-12-01: only the title unless filter_properties names others.
  const names = wanted.length > 0 ? wanted : ["Title"];
  return {
    object: "page",
    id: page.id,
    url: notionUrl(page),
    created_time: page.created,
    in_trash: false,
    properties: Object.fromEntries(names.filter((n) => n in all).map((n) => [n, all[n]])),
  };
}

interface FakeOptions {
  library?: LibraryPage[];
  pageSize?: number;
  query?: (url: URL, init: RequestInit | undefined) => Response | undefined;
}

function fakeNotion({ library = [], pageSize, query }: FakeOptions = {}) {
  const calls: Array<{ method: string; path: string; url: URL; init: RequestInit | undefined }> = [];

  const fetchImpl = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    calls.push({ method, path: url.pathname, url, init });
    const key = `${method} ${url.pathname}`;

    if (key === `GET ${DB_PATH}`) return json(databaseBody);
    if (key === `GET ${DS_PATH}`) {
      return json({ object: "data_source", id: DATA_SOURCE_ID, title: [{ plain_text: "CL" }], properties });
    }
    if (key === `POST ${QUERY_PATH}`) {
      const custom = query?.(url, init);
      if (custom) return custom;
      const body = JSON.parse(String(init?.body)) as { filter: Filter; page_size: number; start_cursor?: string };
      const size = pageSize ?? body.page_size;
      const found = library.filter((page) => matches(body.filter, page));
      const start = body.start_cursor ? Number(body.start_cursor) : 0;
      const slice = found.slice(start, start + size);
      const more = start + size < found.length;
      return json({
        object: "list",
        results: slice.map((page) => pageObject(page, url.searchParams.getAll("filter_properties"))),
        has_more: more,
        next_cursor: more ? String(start + size) : null,
      });
    }
    if (key === `POST ${PAGES_PATH}`) {
      return json({ object: "page", id: NEW_PAGE_ID, url: `https://www.notion.so/${NEW_PAGE_ID.replace(/-/g, "")}` });
    }
    throw new Error(`Unexpected Notion request: ${key}`);
  });

  const creates = () => calls.filter((c) => c.method === "POST" && c.path === PAGES_PATH);
  const queries = () => calls.filter((c) => c.method === "POST" && c.path === QUERY_PATH);
  return { fetchImpl: fetchImpl as unknown as typeof fetch, calls, creates, queries };
}

const configured = (fetchImpl: typeof fetch): NotionOptions => ({
  token: NOTION_TOKEN,
  databaseId: DATABASE_UUID,
  fetchImpl,
});

function check(body: unknown, notion: NotionOptions, token: string | null = API_TOKEN) {
  const app = createApp({ apiToken: API_TOKEN, notion });
  let req = request(app).post("/api/check-duplicate");
  if (token !== null) req = req.set("x-api-token", token);
  return req.send(body as object);
}

function save(body: unknown, notion: NotionOptions, token: string | null = API_TOKEN) {
  const app = createApp({ apiToken: API_TOKEN, notion });
  let req = request(app).post("/api/pages");
  if (token !== null) req = req.set("x-api-token", token);
  return req.send(body as object);
}

/** Checks `url` against a library holding one page with `stored` as its Link. */
async function isDuplicate(stored: string, url: string): Promise<boolean> {
  const notion = fakeNotion({ library: [libraryPage(stored)] });
  const response = await check({ url }, configured(notion.fetchImpl));
  expect(response.status).toBe(200);
  return duplicateCheckResponseSchema.parse(response.body).isDuplicate;
}

const page = {
  title: "A saved article",
  url: "https://example.com/articles/test",
  type: "Blog",
  status: "Later",
  category: "Tech",
  nextAction: "Read & Summarize",
};

let consoleSpies: MockInstance[] = [];

beforeEach(() => {
  consoleSpies = (["log", "info", "warn", "error", "debug"] as const).map((method) =>
    vi.spyOn(console, method).mockImplementation(() => {}),
  );
});

afterEach(() => {
  for (const spy of consoleSpies) {
    for (const call of spy.mock.calls) {
      expect(JSON.stringify(call)).not.toContain(NOTION_TOKEN);
    }
    spy.mockRestore();
  }
});

describe("POST /api/check-duplicate", () => {
  it("finds a page with the same link and returns its title, ID and Notion URL", async () => {
    const existing = libraryPage("https://example.com/articles/test", "How tests work");
    const notion = fakeNotion({ library: [libraryPage("https://example.com/other"), existing] });

    const response = await check({ url: "https://example.com/articles/test" }, configured(notion.fetchImpl));

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      ok: true,
      isDuplicate: true,
      normalizedUrl: "https://example.com/articles/test",
      page: { id: existing.id, url: notionUrl(existing), title: "How tests work" },
      matchCount: 1,
    });
    expect(duplicateCheckResponseSchema.safeParse(response.body).success).toBe(true);
  });

  it("reports no duplicate when the link is not in the library", async () => {
    const notion = fakeNotion({ library: [libraryPage("https://example.com/other")] });

    const response = await check({ url: "https://example.com/new" }, configured(notion.fetchImpl));

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      ok: true,
      isDuplicate: false,
      normalizedUrl: "https://example.com/new",
    });
  });

  it("returns the most recent of several matches, with the count", async () => {
    const older = libraryPage("https://example.com/a", "Older", "2026-01-01T00:00:00.000Z");
    const newer = libraryPage("https://example.com/a?utm_source=x", "Newer", "2026-06-01T00:00:00.000Z");
    const notion = fakeNotion({ library: [older, newer] });

    const response = await check({ url: "https://example.com/a" }, configured(notion.fetchImpl));

    expect(response.body).toMatchObject({ isDuplicate: true, matchCount: 2, page: { title: "Newer" } });
  });

  it("follows pagination to find a match on a later page", async () => {
    const library = [
      ...Array.from({ length: 5 }, (_, i) => libraryPage(`https://example.com/a?utm_source=s${i}&ref=${i}`)),
      libraryPage("https://example.com/a", "The one"),
    ];
    const notion = fakeNotion({ library, pageSize: 2 });

    const response = await check({ url: "https://example.com/a" }, configured(notion.fetchImpl));

    expect(response.body).toMatchObject({ isDuplicate: true, page: { title: "The one" } });
    expect(notion.queries()).toHaveLength(3);
  });

  it("asks Notion for the Title and Link properties and filters by Link", async () => {
    const notion = fakeNotion();

    await check({ url: "https://www.youtube.com/watch?v=abc123&list=PL1" }, configured(notion.fetchImpl));

    const [query] = notion.queries();
    expect(query!.url.searchParams.getAll("filter_properties")).toEqual(["Title", "Link"]);
    expect(JSON.parse(String(query!.init!.body))).toEqual({
      filter: {
        and: [
          { property: "Link", url: { contains: "www.youtube.com/watch" } },
          { property: "Link", url: { contains: "v=abc123" } },
          { property: "Link", url: { contains: "list=PL1" } },
        ],
      },
      page_size: 100,
    });
  });

  it("uses a placeholder title for an untitled page", async () => {
    const notion = fakeNotion({ library: [libraryPage("https://example.com/a", "")] });

    const response = await check({ url: "https://example.com/a" }, configured(notion.fetchImpl));

    expect(response.body).toMatchObject({ page: { title: "Untitled" } });
  });

  describe("normalisation", () => {
    it.each([
      ["stored with tracking", "https://example.com/a?utm_source=x&id=7&fbclid=f", "https://example.com/a?id=7"],
      ["checked with tracking", "https://example.com/a?id=7", "https://example.com/a?id=7&gclid=g&utm_medium=m"],
      ["both with different tracking", "https://example.com/a?utm_source=one", "https://example.com/a?utm_campaign=two"],
      ["YouTube share si removed", "https://www.youtube.com/watch?v=aBcDeFgHiJ1&si=share", "https://www.youtube.com/watch?v=aBcDeFgHiJ1"],
      ["youtu.be share link", "https://youtu.be/aBcDeFgHiJ1", "https://youtu.be/aBcDeFgHiJ1?si=abc"],
      ["video in a playlist", "https://www.youtube.com/watch?v=aBcDeFgHiJ1&list=PLcourse", "https://www.youtube.com/watch?v=aBcDeFgHiJ1&list=PLcourse&si=x"],
      ["playlist", "https://www.youtube.com/playlist?list=PLcourse&si=share", "https://www.youtube.com/playlist?list=PLcourse"],
    ])("treats links as the same resource: %s", async (_label, stored, url) => {
      expect(await isDuplicate(stored, url)).toBe(true);
    });

    it.each([
      ["different YouTube video", "https://www.youtube.com/watch?v=aBcDeFgHiJ1", "https://www.youtube.com/watch?v=ZZZZZZZZZZZ"],
      ["video ID that is a prefix of another", "https://www.youtube.com/watch?v=abc1234", "https://www.youtube.com/watch?v=abc123"],
      ["different playlist", "https://www.youtube.com/playlist?list=PLone", "https://www.youtube.com/playlist?list=PLtwo"],
      ["video alone vs video in a playlist", "https://www.youtube.com/watch?v=aBcDeFgHiJ1&list=PLcourse", "https://www.youtube.com/watch?v=aBcDeFgHiJ1"],
      ["playlist vs a video in it", "https://www.youtube.com/watch?v=aBcDeFgHiJ1&list=PLcourse", "https://www.youtube.com/playlist?list=PLcourse"],
      ["different path", "https://example.com/articles/one", "https://example.com/articles/two"],
      ["path that extends another", "https://example.com/articles/test-2", "https://example.com/articles/test"],
      ["different query value", "https://example.com/a?id=70", "https://example.com/a?id=7"],
      ["different host", "https://blog.example.com/a", "https://example.com/a"],
      ["link containing the URL as a parameter", "https://other.com/?ref=https://example.com/a", "https://example.com/a"],
    ])("does not treat different resources as duplicates: %s", async (_label, stored, url) => {
      expect(await isDuplicate(stored, url)).toBe(false);
    });

    it("ignores pages whose Link is empty", async () => {
      expect(await isDuplicate("", "https://example.com/a")).toBe(false);
      const notion = fakeNotion({ library: [libraryPage(null)] });
      const response = await check({ url: "https://example.com/a" }, configured(notion.fetchImpl));
      expect(response.body).toMatchObject({ isDuplicate: false });
    });
  });

  describe("authentication and validation", () => {
    it("requires the API token and does not contact Notion without it", async () => {
      const notion = fakeNotion();

      for (const token of [null, "wrong-token"]) {
        const response = await check({ url: "https://example.com/a" }, configured(notion.fetchImpl), token);
        expect(response.status).toBe(401);
        expect(response.body).toMatchObject({ ok: false, error: { code: "UNAUTHORIZED" } });
      }
      expect(notion.calls).toHaveLength(0);
    });

    it.each([
      ["a missing url", {}],
      ["an empty url", { url: "  " }],
      ["a relative url", { url: "/articles/test" }],
      ["a javascript: url", { url: "javascript:alert(1)" }],
      ["a non-string url", { url: 42 }],
      ["an unexpected field", { url: "https://example.com/a", allowDuplicate: true }],
    ])("rejects %s with 400 VALIDATION before contacting Notion", async (_label, body) => {
      const notion = fakeNotion();

      const response = await check(body, configured(notion.fetchImpl));

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({ ok: false, error: { code: "VALIDATION" } });
      expect(apiErrorSchema.safeParse(response.body).success).toBe(true);
      expect(notion.calls).toHaveLength(0);
    });

    it("returns 503 when Notion is not configured", async () => {
      const response = await check({ url: "https://example.com/a" }, {});

      expect(response.status).toBe(503);
      expect(response.body).toMatchObject({ error: { code: "NOTION_ERROR" } });
    });
  });

  describe("Notion failures never mean \"no duplicate\"", () => {
    const failing = (respond: () => Response) => fakeNotion({ query: () => respond() });

    it.each([
      ["a Notion server error", () => notionError(500, "internal_server_error", "boom"), 502, "NOTION_ERROR"],
      ["a missing read permission", () => notionError(403, "restricted_resource", "no"), 502, "NOTION_ERROR"],
      ["a rejected query", () => notionError(400, "validation_error", "bad filter"), 502, "NOTION_ERROR"],
      ["a rate limit", () => notionError(429, "rate_limited", "slow down", { "retry-after": "7" }), 503, "RATE_LIMITED"],
      ["an unreadable list", () => json({ object: "list" }), 502, "NOTION_ERROR"],
      ["partial page objects", () => json({ results: [{ object: "page", id: "x" }], has_more: false }), 502, "NOTION_ERROR"],
      ["pages without the Link value", () => json({ results: [{ object: "page", id: "x", url: "https://www.notion.so/x", properties: { Title: { title: [] } } }], has_more: false }), 502, "NOTION_ERROR"],
      ["more results without a cursor", () => json({ results: [], has_more: true, next_cursor: null }), 502, "NOTION_ERROR"],
    ])("reports %s as an error", async (_label, respond, status, code) => {
      const notion = failing(respond);

      const response = await check({ url: "https://example.com/a" }, configured(notion.fetchImpl));

      expect(response.status).toBe(status);
      expect(response.body).toMatchObject({ ok: false, error: { code } });
      expect(response.body.isDuplicate).toBeUndefined();
      expect(response.body.error.message).toMatch(/Could not check for duplicates/);
      expect(response.body.error.message).toContain(code === "RATE_LIMITED" ? "7 seconds" : "");
    });

    it("reports a timeout as an error without retrying", async () => {
      const notion = fakeNotion({
        query: () => {
          throw new DOMException("The operation timed out.", "TimeoutError");
        },
      });

      const response = await check({ url: "https://example.com/a" }, configured(notion.fetchImpl));

      expect(response.status).toBe(502);
      expect(response.body).toMatchObject({ ok: false, error: { code: "NOTION_ERROR" } });
      expect(notion.queries()).toHaveLength(1);
    });

    it("gives up rather than reading an unbounded number of candidates", async () => {
      const library = Array.from({ length: 30 }, (_, i) => libraryPage(`https://example.com/?p=${i}`));
      const notion = fakeNotion({ library, pageSize: 1 });

      const response = await check({ url: "https://example.com/" }, configured(notion.fetchImpl));

      expect(response.status).toBe(502);
      expect(response.body.error.message).toMatch(/more than 1000/);
      expect(notion.queries()).toHaveLength(10);
    });

    it("does not reveal the Notion token in errors", async () => {
      const notion = failing(() => notionError(401, "unauthorized", "API token is invalid."));

      const response = await check({ url: "https://example.com/a" }, configured(notion.fetchImpl));

      expect(JSON.stringify(response.body)).not.toContain(NOTION_TOKEN);
    });
  });

  it("is read-only: it never creates, updates or deletes anything", async () => {
    const notion = fakeNotion({ library: [libraryPage("https://example.com/a")] });

    await check({ url: "https://example.com/a" }, configured(notion.fetchImpl));
    await check({ url: "https://example.com/b" }, configured(notion.fetchImpl));

    for (const call of notion.calls) {
      expect([`GET ${DB_PATH}`, `GET ${DS_PATH}`, `POST ${QUERY_PATH}`]).toContain(`${call.method} ${call.path}`);
    }
  });
});

describe("POST /api/pages duplicate guard", () => {
  it("rejects a duplicate by default with 409 DUPLICATE and the existing page", async () => {
    const existing = libraryPage("https://example.com/articles/test?utm_source=rss", "Already here");
    const notion = fakeNotion({ library: [existing] });

    const response = await save(page, configured(notion.fetchImpl));

    expect(response.status).toBe(409);
    expect(response.body).toEqual({
      ok: false,
      error: {
        code: "DUPLICATE",
        message: 'This link is already in the Content Library as "Already here". Nothing was saved.',
        existingPage: { id: existing.id, url: notionUrl(existing), title: "Already here" },
      },
    });
    expect(apiErrorSchema.safeParse(response.body).success).toBe(true);
    expect(notion.creates()).toHaveLength(0);
  });

  it("treats allowDuplicate: false the same as leaving it out", async () => {
    const notion = fakeNotion({ library: [libraryPage(page.url)] });

    const response = await save({ ...page, allowDuplicate: false }, configured(notion.fetchImpl));

    expect(response.status).toBe(409);
    expect(notion.creates()).toHaveLength(0);
  });

  it("saves normally when the link is new", async () => {
    const notion = fakeNotion({ library: [libraryPage("https://example.com/other")] });

    const response = await save(page, configured(notion.fetchImpl));

    expect(response.status).toBe(201);
    expect(createPageResponseSchema.safeParse(response.body).success).toBe(true);
    expect(notion.creates()).toHaveLength(1);
  });

  it("creates a new, separate page with allowDuplicate: true", async () => {
    const existing = libraryPage(page.url, "Already here");
    const notion = fakeNotion({ library: [existing] });

    const response = await save({ ...page, allowDuplicate: true }, configured(notion.fetchImpl));

    expect(response.status).toBe(201);
    expect(response.body.page.id).toBe(NEW_PAGE_ID);
    expect(response.body.page.id).not.toBe(existing.id);
    expect(notion.creates()).toHaveLength(1);
    expect(notion.queries()).toHaveLength(0);
  });

  it("never sends allowDuplicate to Notion and never touches the existing page", async () => {
    const existing = libraryPage(page.url);
    const notion = fakeNotion({ library: [existing] });

    await save({ ...page, allowDuplicate: true }, configured(notion.fetchImpl));

    const body = JSON.parse(String(notion.creates()[0]!.init!.body));
    expect(body).not.toHaveProperty("allowDuplicate");
    expect(body.parent).toEqual({ type: "data_source_id", data_source_id: DATA_SOURCE_ID });
    expect(JSON.stringify(notion.calls.map((c) => c.path))).not.toContain(existing.id);
    for (const call of notion.calls) {
      expect(["GET", "POST"]).toContain(call.method);
    }
  });

  it("catches a duplicate added after the popup's own check", async () => {
    const library: LibraryPage[] = [];
    const notion = fakeNotion({ library });

    const first = await check({ url: page.url }, configured(notion.fetchImpl));
    expect(first.body).toMatchObject({ isDuplicate: false });

    library.push(libraryPage(page.url, "Saved from another window"));
    const response = await save(page, configured(notion.fetchImpl));

    expect(response.status).toBe(409);
    expect(response.body.error.existingPage.title).toBe("Saved from another window");
    expect(notion.creates()).toHaveLength(0);
  });

  it("does not create the page when the duplicate check fails, and says so definitely", async () => {
    const notion = fakeNotion({ query: () => notionError(503, "service_unavailable", "down") });

    const response = await save(page, configured(notion.fetchImpl));

    expect(response.status).toBe(502);
    expect(response.body).toMatchObject({ ok: false, error: { code: "NOTION_ERROR" } });
    expect(response.body.error.message).toMatch(/Could not check for duplicates/);
    // Nothing was written, so this is not an unconfirmed save.
    expect(response.body.error.message).not.toContain(SAVE_UNCONFIRMED_NOTE);
    expect(notion.creates()).toHaveLength(0);
  });

  describe("allowDuplicate bypasses nothing else", () => {
    it.each([
      ["a string", "true"],
      ["a number", 1],
      ["null", null],
    ])("rejects allowDuplicate as %s", async (_label, value) => {
      const notion = fakeNotion();

      const response = await save({ ...page, allowDuplicate: value }, configured(notion.fetchImpl));

      expect(response.status).toBe(400);
      expect(response.body.error.message).toMatch(/allowDuplicate/);
      expect(notion.calls).toHaveLength(0);
    });

    it("still requires the API token", async () => {
      const notion = fakeNotion();

      const response = await save({ ...page, allowDuplicate: true }, configured(notion.fetchImpl), null);

      expect(response.status).toBe(401);
      expect(notion.calls).toHaveLength(0);
    });

    it.each([
      ["a missing title", { title: "" }],
      ["an invalid URL", { url: "ftp://example.com/a" }],
      ["a Rating", { rating: "⭐" }],
    ])("still rejects %s", async (_label, change) => {
      const notion = fakeNotion();

      const response = await save({ ...page, ...change, allowDuplicate: true }, configured(notion.fetchImpl));

      expect(response.status).toBe(400);
      expect(notion.creates()).toHaveLength(0);
    });

    it("still rejects an option that is not in Notion", async () => {
      const notion = fakeNotion();

      const response = await save({ ...page, category: "Science", allowDuplicate: true }, configured(notion.fetchImpl));

      expect(response.status).toBe(422);
      expect(response.body).toMatchObject({ error: { code: "UNKNOWN_OPTION" } });
      expect(notion.creates()).toHaveLength(0);
    });
  });
});

describe("audit regressions: equivalent links stored in another form", () => {
  const ID = "aBcDeFgHiJ1";
  const watch = `https://www.youtube.com/watch?v=${ID}`;

  describe("B1: YouTube videos in alternative URL formats", () => {
    it.each([
      ["stored youtu.be, checked watch", `https://youtu.be/${ID}`, watch],
      ["stored youtu.be with si, checked watch with themeRefresh", `https://youtu.be/${ID}?si=AbC123`, `${watch}&themeRefresh=1`],
      ["stored watch, checked youtu.be", watch, `https://youtu.be/${ID}?si=share`],
      ["checked with pp", watch, `${watch}&pp=ygUFaGVsbG8%3D`],
      ["checked with t", watch, `${watch}&t=30s`],
      ["stored with t, checked without", `${watch}&t=1m5s`, watch],
      ["checked from a mix (list=RD…, start_radio)", watch, `${watch}&list=RD${ID}&start_radio=1`],
      ["checked with feature and ab_channel", watch, `${watch}&feature=shared&ab_channel=Someone`],
      ["stored on m.youtube.com", `https://m.youtube.com/watch?v=${ID}`, watch],
      ["stored as an embed", `https://www.youtube.com/embed/${ID}?start=10`, watch],
      ["stored over http", `http://www.youtube.com/watch?v=${ID}`, watch],
      ["video in a playlist: youtu.be with list vs watch with index and pp", `https://youtu.be/${ID}?list=PLcourse`, `${watch}&list=PLcourse&index=3&pp=x`],
      ["playlist with extra parameters", "https://www.youtube.com/playlist?list=PLcourse&jct=abc", "https://www.youtube.com/playlist?list=PLcourse"],
    ])("finds the existing page: %s", async (_label, stored, url) => {
      expect(await isDuplicate(stored, url)).toBe(true);
    });

    it.each([
      ["another video, youtu.be", `https://youtu.be/${ID}`, "https://www.youtube.com/watch?v=ZZZZZZZZZZZ"],
      ["same video in a real playlist vs alone", `https://youtu.be/${ID}?list=PLcourse`, watch],
      ["same video in two different playlists", `${watch}&list=PLone`, `${watch}&list=PLtwo`],
      ["playlist vs a video in it", `${watch}&list=PLcourse`, "https://www.youtube.com/playlist?list=PLcourse"],
    ])("keeps different resources apart: %s", async (_label, stored, url) => {
      expect(await isDuplicate(stored, url)).toBe(false);
    });

    it("searches Notion by the video id, so youtu.be links become candidates", async () => {
      const notion = fakeNotion({ library: [libraryPage(`https://youtu.be/${ID}?si=x`, "Stored video")] });

      const response = await check({ url: `${watch}&themeRefresh=1` }, configured(notion.fetchImpl));

      expect(response.body).toMatchObject({ isDuplicate: true, normalizedUrl: watch, page: { title: "Stored video" } });
      const filter = JSON.parse(String(notion.queries()[0]!.init!.body)).filter;
      expect(filter).toEqual({ property: "Link", url: { contains: ID } });
    });

    it("blocks a save of the same video stored as youtu.be (409, nothing created)", async () => {
      const notion = fakeNotion({ library: [libraryPage(`https://youtu.be/${ID}`, "Stored video")] });

      const response = await save({ ...page, url: `${watch}&t=30` }, configured(notion.fetchImpl));

      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe("DUPLICATE");
      expect(notion.creates()).toHaveLength(0);
    });
  });

  describe("B2: query strings keep their encoding when tracking parameters are removed", () => {
    it.each([
      ["%20 in a value", "https://example.com/search?q=a%20b", "https://example.com/search?q=a%20b&utm_source=x"],
      ["%20 in a value, tracking stored", "https://example.com/search?q=a%20b&utm_source=x", "https://example.com/search?q=a%20b"],
      ["+ in a value", "https://example.com/search?q=a+b&fbclid=1", "https://example.com/search?q=a+b"],
      ["valueless parameter", "https://example.com/p?print", "https://example.com/p?print&utm_source=x"],
      ["empty value", "https://example.com/p?print=", "https://example.com/p?print=&gclid=2"],
      ["tracking mixed between meaningful parameters", "https://example.com/a?id=7&page=2", "https://example.com/a?utm_source=x&id=7&fbclid=y&page=2&gclid=z"],
      ["encoded reserved characters", "https://example.com/go?next=%2Fa%3Fb%3D1", "https://example.com/go?utm_medium=m&next=%2Fa%3Fb%3D1"],
    ])("finds the existing page: %s", async (_label, stored, url) => {
      expect(await isDuplicate(stored, url)).toBe(true);
    });

    it.each([
      ["different value", "https://example.com/search?q=a%20b", "https://example.com/search?q=ab&utm_source=x"],
      ["different id", "https://example.com/a?id=7&utm_source=x", "https://example.com/a?id=8"],
      ["extra meaningful parameter", "https://example.com/a?id=7", "https://example.com/a?id=7&page=2&utm_source=x"],
    ])("keeps different resources apart: %s", async (_label, stored, url) => {
      expect(await isDuplicate(stored, url)).toBe(false);
    });
  });
});

describe("candidateFilter", () => {
  it("uses the host and path alone for a URL without a query", () => {
    expect(candidateFilter("https://example.com/articles/test")).toEqual({
      property: "Link",
      url: { contains: "example.com/articles/test" },
    });
  });

  it("drops a bare root path so links with and without a trailing slash are candidates", () => {
    expect(candidateFilter("https://example.com/")).toEqual({
      property: "Link",
      url: { contains: "example.com" },
    });
  });

  it("adds at most four query segments", () => {
    const filter = candidateFilter("https://example.com/a?b=1&c=2&d=3&e=4&f=5") as { and: unknown[] };
    expect(filter.and).toHaveLength(5);
  });

  it("searches a YouTube video in a playlist by both ids (B1)", () => {
    expect(candidateFilter("https://www.youtube.com/watch?v=aBcDeFgHiJ1&list=PLcourse")).toEqual({
      and: [
        { property: "Link", url: { contains: "aBcDeFgHiJ1" } },
        { property: "Link", url: { contains: "PLcourse" } },
      ],
    });
    expect(candidateFilter("https://www.youtube.com/playlist?list=PLcourse")).toEqual({
      property: "Link",
      url: { contains: "PLcourse" },
    });
  });

  it("keeps the host-and-path search for YouTube pages that are not videos or playlists", () => {
    expect(candidateFilter("https://www.youtube.com/@channel")).toEqual({
      property: "Link",
      url: { contains: "www.youtube.com/@channel" },
    });
  });
});
