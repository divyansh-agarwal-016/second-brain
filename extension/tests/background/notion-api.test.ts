import { describe, expect, it, vi } from "vitest";
import { SAVE_UNCONFIRMED_NOTE } from "@sbc/shared";
import { checkDuplicateUrl, requestNotionSchema, savePageToNotion } from "../../src/background/notion-api";
import type { Settings } from "../../src/storage/settings";
import { makeNotionSchema } from "../fixtures/notion";

/** The backend is mocked: every request goes to the injected fetch. */

const settings: Settings = { backendUrl: "http://localhost:3000", apiToken: "test-token" };
const PAGE_URL = "https://www.notion.so/Test-11111111222243338444555555555555";

const page = {
  title: "How X works",
  url: "https://example.com/x",
  type: "Blog",
  status: "Later",
  category: "Tech",
  nextAction: "Read & Summarize",
  whySaved: "Useful background.",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

const apiError = (status: number, code: string, message: string) =>
  json({ ok: false, error: { code, message } }, status);

function fetchReturning(respond: () => Response | Promise<Response>) {
  return vi.fn(async (_input: string | URL | Request, _init?: RequestInit) => respond());
}

describe("requestNotionSchema", () => {
  it("loads the schema from the backend with the API token", async () => {
    const schema = makeNotionSchema();
    const fetchImpl = fetchReturning(() => json({ ok: true, schema }));

    expect(await requestNotionSchema(settings, fetchImpl)).toEqual({ ok: true, schema });

    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe("http://localhost:3000/api/notion/schema");
    expect(init?.headers).toEqual({ "x-api-token": "test-token" });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it("does not call the backend without a saved token", async () => {
    const fetchImpl = fetchReturning(() => json({}));

    expect(await requestNotionSchema({ ...settings, apiToken: "" }, fetchImpl)).toMatchObject({
      ok: false,
      error: { code: "NOT_CONFIGURED" },
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("reports an invalid API token", async () => {
    const result = await requestNotionSchema(
      settings,
      fetchReturning(() => apiError(401, "UNAUTHORIZED", "Missing or invalid API token.")),
    );

    expect(result).toEqual({
      ok: false,
      error: { code: "UNAUTHORIZED", message: "The backend rejected the API token. Check the token in Settings." },
    });
  });

  it("reports an unreachable backend", async () => {
    const result = await requestNotionSchema(
      settings,
      fetchReturning(() => Promise.reject(new TypeError("Failed to fetch"))),
    );

    expect(result).toEqual({
      ok: false,
      error: {
        code: "BACKEND_UNAVAILABLE",
        message: "Could not reach the backend at http://localhost:3000. Make sure it is running.",
      },
    });
  });

  it("passes the backend's Notion configuration error through", async () => {
    const message = "Notion is not configured. Set NOTION_DATABASE_ID in the backend's environment variables (backend/.env when running locally) and restart the backend.";
    const result = await requestNotionSchema(settings, fetchReturning(() => apiError(503, "NOTION_ERROR", message)));

    expect(result).toEqual({ ok: false, error: { code: "NOTION_ERROR", message } });
  });

  it("rejects a schema response it cannot read", async () => {
    const result = await requestNotionSchema(
      settings,
      fetchReturning(() => json({ ok: true, schema: { properties: "nope" } })),
    );

    expect(result).toMatchObject({ ok: false, error: { code: "UNEXPECTED_RESPONSE" } });
  });

  it("reports a non-JSON error page as unexpected", async () => {
    const result = await requestNotionSchema(
      settings,
      fetchReturning(() => new Response("<html>Bad gateway</html>", { status: 502 })),
    );

    expect(result).toEqual({
      ok: false,
      error: {
        code: "UNEXPECTED_RESPONSE",
        message: "The backend at http://localhost:3000 returned an unexpected response (HTTP 502).",
      },
    });
  });
});

describe("savePageToNotion", () => {
  const created = () => json({ ok: true, created: true, page: { id: "p1", url: PAGE_URL } }, 201);

  it("posts the page to the backend and returns the created page", async () => {
    const fetchImpl = fetchReturning(created);

    expect(await savePageToNotion(settings, page, fetchImpl)).toEqual({
      ok: true,
      page: { id: "p1", url: PAGE_URL },
    });
  });

  it("sends exactly the shared request to POST /api/pages", async () => {
    const fetchImpl = fetchReturning(created);

    await savePageToNotion(settings, page, fetchImpl);

    expect(fetchImpl).toHaveBeenCalledOnce();
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe("http://localhost:3000/api/pages");
    expect(init?.method).toBe("POST");
    expect(init?.headers).toEqual({ "x-api-token": "test-token", "Content-Type": "application/json" });
    expect(JSON.parse(String(init?.body))).toEqual(page);
  });

  it("never sends the request to Notion directly", async () => {
    const fetchImpl = fetchReturning(created);

    await savePageToNotion(settings, page, fetchImpl);

    for (const [url] of fetchImpl.mock.calls) {
      expect(String(url)).not.toContain("notion.com");
    }
  });

  it.each([
    ["a Rating field", { ...page, rating: "⭐" }],
    ["a missing title", { ...page, title: "" }],
    ["an invalid URL", { ...page, url: "javascript:alert(1)" }],
    ["a missing category", { ...page, category: undefined }],
  ])("rejects %s without contacting the backend", async (_label, invalid) => {
    const fetchImpl = fetchReturning(created);

    const result = await savePageToNotion(settings, invalid, fetchImpl);

    expect(result).toMatchObject({ ok: false, uncertain: false, error: { code: "VALIDATION" } });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("does not call the backend without a saved token", async () => {
    const fetchImpl = fetchReturning(created);

    const result = await savePageToNotion({ ...settings, apiToken: "" }, page, fetchImpl);

    expect(result).toMatchObject({ ok: false, uncertain: false, error: { code: "NOT_CONFIGURED" } });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it.each([
    [401, "UNAUTHORIZED", "Missing or invalid API token.", "UNAUTHORIZED"],
    [400, "VALIDATION", "Invalid page details. url: required.", "VALIDATION"],
    [422, "UNKNOWN_OPTION", 'Status "In progress" is not an option. Choose one of: Later, Current, Done.', "UNKNOWN_OPTION"],
    [502, "NOTION_ERROR", 'The integration is not allowed to add pages to the Content Library. Make sure it has the "Insert content" capability.', "NOTION_ERROR"],
    [503, "NOTION_ERROR", "Notion is not configured. Set NOTION_TOKEN in the backend's environment variables (backend/.env when running locally) and restart the backend.", "NOTION_ERROR"],
    [503, "RATE_LIMITED", "Notion's rate limit was reached, so the page was not created. Try again in 12 seconds.", "RATE_LIMITED"],
  ])("maps HTTP %i %s to a definite %s failure", async (status, code, message, expected) => {
    const result = await savePageToNotion(settings, page, fetchReturning(() => apiError(status, code, message)));

    expect(result).toMatchObject({ ok: false, uncertain: false, error: { code: expected } });
    if (expected !== "UNAUTHORIZED") {
      expect(result).toMatchObject({ error: { message } });
    }
  });

  it("treats a backend timeout (504) as unconfirmed", async () => {
    const result = await savePageToNotion(
      settings,
      page,
      fetchReturning(() => apiError(504, "NOTION_ERROR", `Notion did not respond in time. ${SAVE_UNCONFIRMED_NOTE}`)),
    );

    expect(result).toMatchObject({ ok: false, uncertain: true });
    expect(!result.ok && result.error.message).toMatch(/could not be confirmed.*check the Content Library/);
  });

  it("treats an unconfirmed 502 from the backend as unconfirmed", async () => {
    const result = await savePageToNotion(
      settings,
      page,
      fetchReturning(() =>
        apiError(502, "NOTION_ERROR", `Notion is unavailable or the connection failed. ${SAVE_UNCONFIRMED_NOTE}`),
      ),
    );

    expect(result).toMatchObject({ ok: false, uncertain: true });
  });

  it("treats its own timeout as unconfirmed and does not retry", async () => {
    const fetchImpl = fetchReturning(() =>
      Promise.reject(new DOMException("The operation timed out.", "TimeoutError")),
    );

    const result = await savePageToNotion(settings, page, fetchImpl);

    expect(result).toMatchObject({ ok: false, uncertain: true, error: { code: "BACKEND_UNAVAILABLE" } });
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it("reports an unreachable backend as a definite failure with guidance", async () => {
    const fetchImpl = fetchReturning(() => Promise.reject(new TypeError("Failed to fetch")));

    const result = await savePageToNotion(settings, page, fetchImpl);

    expect(result).toMatchObject({ ok: false, uncertain: false, error: { code: "BACKEND_UNAVAILABLE" } });
    expect(!result.ok && result.error.message).toMatch(/Make sure it is running/);
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it("does not report success for an unreadable 2xx reply", async () => {
    const result = await savePageToNotion(settings, page, fetchReturning(() => json({ ok: true }, 201)));

    expect(result).toMatchObject({ ok: false, uncertain: true, error: { code: "UNEXPECTED_RESPONSE" } });
  });
});

describe("checkDuplicateUrl", () => {
  const EXISTING = { id: "e1", url: PAGE_URL, title: "Already saved" };

  it("posts the URL to the backend with the API token", async () => {
    const fetchImpl = fetchReturning(() => json({ ok: true, isDuplicate: false, normalizedUrl: page.url }));

    expect(await checkDuplicateUrl(settings, page.url, fetchImpl)).toEqual({ ok: true, duplicate: null });

    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe("http://localhost:3000/api/check-duplicate");
    expect(init?.method).toBe("POST");
    expect(init?.headers).toEqual({ "x-api-token": "test-token", "Content-Type": "application/json" });
    expect(JSON.parse(String(init?.body))).toEqual({ url: page.url });
    expect(String(url)).not.toContain("notion.com");
  });

  it("returns the existing page when the link is a duplicate", async () => {
    const fetchImpl = fetchReturning(() =>
      json({ ok: true, isDuplicate: true, normalizedUrl: page.url, page: EXISTING, matchCount: 2 }),
    );

    expect(await checkDuplicateUrl(settings, page.url, fetchImpl)).toEqual({ ok: true, duplicate: EXISTING });
  });

  it.each([
    ["an empty URL", ""],
    ["a javascript: URL", "javascript:alert(1)"],
    ["a non-string", 7],
  ])("rejects %s without contacting the backend", async (_label, url) => {
    const fetchImpl = fetchReturning(() => json({}));

    expect(await checkDuplicateUrl(settings, url, fetchImpl)).toMatchObject({
      ok: false,
      error: { code: "VALIDATION" },
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("does not call the backend without a saved token", async () => {
    const fetchImpl = fetchReturning(() => json({}));

    expect(await checkDuplicateUrl({ ...settings, apiToken: "" }, page.url, fetchImpl)).toMatchObject({
      ok: false,
      error: { code: "NOT_CONFIGURED" },
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it.each([
    ["an unreachable backend", () => Promise.reject(new TypeError("Failed to fetch")), "BACKEND_UNAVAILABLE"],
    ["a timeout", () => Promise.reject(new DOMException("timed out", "TimeoutError")), "BACKEND_UNAVAILABLE"],
    ["an invalid token", () => apiError(401, "UNAUTHORIZED", "Missing or invalid API token."), "UNAUTHORIZED"],
    ["a Notion failure", () => apiError(502, "NOTION_ERROR", "Could not check for duplicates. Notion is unavailable."), "NOTION_ERROR"],
    ["a rate limit", () => apiError(503, "RATE_LIMITED", "Try again in 5 seconds."), "RATE_LIMITED"],
    ["an unreadable reply", () => json({ ok: true }), "UNEXPECTED_RESPONSE"],
    ["a reply without the existing page", () => json({ ok: true, isDuplicate: true, normalizedUrl: page.url }), "UNEXPECTED_RESPONSE"],
    ["an HTML error page", () => new Response("<html>502</html>", { status: 502 }), "UNEXPECTED_RESPONSE"],
  ] as const)("reports %s as a failed check, never as no duplicate", async (_label, respond, code) => {
    const fetchImpl = fetchReturning(respond as () => Response | Promise<Response>);

    const result = await checkDuplicateUrl(settings, page.url, fetchImpl);

    expect(result).toMatchObject({ ok: false, error: { code } });
    expect(fetchImpl).toHaveBeenCalledOnce();
  });
});

describe("savePageToNotion and duplicates", () => {
  const EXISTING = { id: "e1", url: PAGE_URL, title: "Already saved" };
  const created = () => json({ ok: true, created: true, page: { id: "p2", url: PAGE_URL } }, 201);

  it("does not send allowDuplicate on a normal save, even when false is given", async () => {
    const fetchImpl = fetchReturning(created);

    await savePageToNotion(settings, { ...page, allowDuplicate: false }, fetchImpl);

    expect(JSON.parse(String(fetchImpl.mock.calls[0]![1]?.body))).not.toHaveProperty("allowDuplicate");
  });

  it("sends allowDuplicate: true when asked to", async () => {
    const fetchImpl = fetchReturning(created);

    await savePageToNotion(settings, { ...page, allowDuplicate: true }, fetchImpl);

    expect(JSON.parse(String(fetchImpl.mock.calls[0]![1]?.body))).toEqual({ ...page, allowDuplicate: true });
  });

  it("rejects a non-boolean allowDuplicate without contacting the backend", async () => {
    const fetchImpl = fetchReturning(created);

    const result = await savePageToNotion(settings, { ...page, allowDuplicate: "yes" }, fetchImpl);

    expect(result).toMatchObject({ ok: false, uncertain: false, error: { code: "VALIDATION" } });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("reports a 409 DUPLICATE as a definite failure with the existing page", async () => {
    const fetchImpl = fetchReturning(() =>
      json({ ok: false, error: { code: "DUPLICATE", message: "Already in the Content Library.", existingPage: EXISTING } }, 409),
    );

    expect(await savePageToNotion(settings, page, fetchImpl)).toEqual({
      ok: false,
      uncertain: false,
      error: { code: "DUPLICATE", message: "Already in the Content Library." },
      existingPage: EXISTING,
    });
    expect(fetchImpl).toHaveBeenCalledOnce();
  });
});

describe("backend URLs that would expose the API token", () => {
  const insecure: Settings = { backendUrl: "http://api.example.com", apiToken: "test-token" };

  it.each([
    ["the schema", (fetchImpl: typeof fetch) => requestNotionSchema(insecure, fetchImpl)],
    ["a duplicate check", (fetchImpl: typeof fetch) => checkDuplicateUrl(insecure, page.url, fetchImpl)],
    ["a save", (fetchImpl: typeof fetch) => savePageToNotion(insecure, page, fetchImpl)],
  ])("never sends the token over plain http to another computer (%s)", async (_name, call) => {
    const fetchImpl = fetchReturning(() => json({}));

    const result = await call(fetchImpl);

    expect(result).toMatchObject({ ok: false, error: { code: "NOT_CONFIGURED" } });
    expect(result).not.toHaveProperty("uncertain", true);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("uses an https backend", async () => {
    const fetchImpl = fetchReturning(() => json({ ok: true, schema: makeNotionSchema() }));

    await requestNotionSchema({ backendUrl: "https://api.example.com", apiToken: "t" }, fetchImpl);

    expect(fetchImpl.mock.calls[0]![0]).toBe("https://api.example.com/api/notion/schema");
  });
});
