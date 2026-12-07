import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { collectPageSnapshot } from "../../src/extractors/collect-page-snapshot";
import { STALE_WARNING } from "../../src/extractors/youtube";
import type { PageMetadataResponse } from "../../src/messages";
import { makeSnapshot } from "../fixtures/snapshots";

/**
 * Message-level tests: the real background script, with the WebExtension API
 * and `fetch` replaced by mocks. Nothing here touches a browser or network.
 */

type Listener = (
  message: unknown,
  sender: unknown,
  sendResponse: (response: unknown) => void,
) => boolean | undefined;

const fake = vi.hoisted(() => {
  const state = { listener: null as Listener | null };
  const browser = {
    runtime: {
      id: "test-extension-id",
      getURL: (path: string) => `chrome-extension://test-extension-id/${path}`,
      onMessage: {
        addListener: vi.fn((listener: Listener) => {
          state.listener = listener;
        }),
      },
    },
    tabs: { query: vi.fn() },
    scripting: { executeScript: vi.fn() },
    storage: { local: { get: vi.fn() } },
    permissions: { contains: vi.fn() },
  };
  return { state, browser };
});

vi.mock("../../src/compat/browser", () => ({ browser: fake.browser }));

await import("../../src/background/index");

const ARTICLE = "https://blog.example.com/posts/how-x-works";
const NEW_ID = "NEWvideo001";
const OLD_ID = "OLDvideo001";
const watchUrl = (id: string) => `https://www.youtube.com/watch?v=${id}`;

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  fake.browser.tabs.query.mockReset();
  fake.browser.scripting.executeScript.mockReset();
  fake.browser.storage.local.get.mockReset().mockResolvedValue({
    settings: { backendUrl: "http://localhost:3000", apiToken: "test-token" },
  });
  fetchMock.mockReset().mockRejectedValue(new Error("Unexpected network call"));
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const POPUP_SENDER = { id: "test-extension-id", url: "chrome-extension://test-extension-id/popup/popup.html" };

/** Dispatches a message as the popup would and waits for the response. */
async function send(
  message: unknown,
  sender: unknown = POPUP_SENDER,
): Promise<{ keptOpen: unknown; response: unknown }> {
  const listener = fake.state.listener;
  if (!listener) {
    throw new Error("The background script did not register a message listener.");
  }

  let resolve!: (value: unknown) => void;
  const responded = new Promise((r) => {
    resolve = r;
  });
  const keptOpen = listener(message, sender, resolve);

  return { keptOpen, response: keptOpen === true ? await responded : undefined };
}

async function requestMetadata(): Promise<PageMetadataResponse> {
  const { keptOpen, response } = await send({ type: "GET_PAGE_METADATA" });
  expect(keptOpen).toBe(true);
  return response as PageMetadataResponse;
}

function activeTab(url: string, title: string, id = 7) {
  fake.browser.tabs.query.mockResolvedValue([{ id, url, title }]);
}

function injectionReturns(result: unknown) {
  fake.browser.scripting.executeScript.mockResolvedValue([{ frameId: 0, result }]);
}

describe("GET_PAGE_METADATA", () => {
  it("collects the snapshot in the active tab and responds with extracted metadata", async () => {
    activeTab(`${ARTICLE}?utm_source=hn`, "How X works | Example Blog");
    injectionReturns(
      makeSnapshot(`${ARTICLE}?utm_source=hn`, {
        documentTitle: "How X works | Example Blog",
        canonicalUrl: ARTICLE,
        meta: { "og:title": "How X Works", "og:description": "A deep dive." },
      }),
    );

    expect(await requestMetadata()).toEqual({
      ok: true,
      extractor: "generic",
      snapshotSource: "page",
      metadata: {
        title: "How X Works",
        url: ARTICLE,
        type: "Blog",
        description: "A deep dive.",
        thumbnailUrl: null,
        publication: "blog.example.com",
        warning: null,
      },
    });

    expect(fake.browser.tabs.query).toHaveBeenCalledWith({
      active: true,
      lastFocusedWindow: true,
    });
    expect(fake.browser.scripting.executeScript).toHaveBeenCalledExactlyOnceWith({
      target: { tabId: 7 },
      func: collectPageSnapshot,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("falls back to tab data when the browser refuses injection", async () => {
    activeTab("https://chromewebstore.google.com/detail/x", "Some extension");
    fake.browser.scripting.executeScript.mockRejectedValue(
      new Error("The extensions gallery cannot be scripted."),
    );

    expect(await requestMetadata()).toMatchObject({
      ok: true,
      extractor: "generic",
      snapshotSource: "tab",
      metadata: { title: "Some extension", url: "https://chromewebstore.google.com/detail/x" },
    });
  });

  it("falls back to tab data when Firefox reports a frame error", async () => {
    activeTab(ARTICLE, "How X works");
    fake.browser.scripting.executeScript.mockResolvedValue([
      { frameId: 0, error: new Error("Missing host permission for the tab") },
    ]);

    expect(await requestMetadata()).toMatchObject({ ok: true, snapshotSource: "tab" });
  });

  it("falls back to tab data when injection returns a malformed result", async () => {
    activeTab(ARTICLE, "How X works");
    injectionReturns({ url: 12, jsonLd: "nope" });

    expect(await requestMetadata()).toMatchObject({
      ok: true,
      snapshotSource: "tab",
      metadata: { title: "How X works", url: ARTICLE },
    });
  });

  it("reports a missing active tab", async () => {
    fake.browser.tabs.query.mockResolvedValue([]);

    expect(await requestMetadata()).toMatchObject({
      ok: false,
      error: { code: "NO_ACTIVE_TAB" },
    });
    expect(fake.browser.scripting.executeScript).not.toHaveBeenCalled();
  });

  it("does not inject into a browser page", async () => {
    activeTab("chrome://settings", "Settings");

    expect(await requestMetadata()).toMatchObject({
      ok: false,
      error: { code: "UNSUPPORTED_PAGE" },
    });
    expect(fake.browser.scripting.executeScript).not.toHaveBeenCalled();
  });

  it("reports a tab query failure as an error response", async () => {
    fake.browser.tabs.query.mockRejectedValue(new Error("No window"));

    expect(await requestMetadata()).toEqual({
      ok: false,
      error: { code: "UNKNOWN", message: "Could not read the active page: No window" },
    });
  });
});

describe("GET_PAGE_METADATA: YouTube oEmbed through the backend", () => {
  function staleYouTubePage() {
    activeTab(watchUrl(NEW_ID), "New video title - YouTube", 9);
    injectionReturns(
      makeSnapshot(watchUrl(NEW_ID), {
        documentTitle: "New video title - YouTube",
        canonicalUrl: watchUrl(OLD_ID),
        meta: { "og:title": "Old video title" },
        youtube: { liveTitle: "New video title" },
      }),
    );
  }

  it("uses the backend's oEmbed metadata for a stale page", async () => {
    staleYouTubePage();
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          ok: true,
          metadata: {
            title: "New video title (oEmbed)",
            thumbnailUrl: null,
            authorName: "New Channel",
            providerName: "YouTube",
          },
        }),
        { status: 200 },
      ),
    );

    expect(await requestMetadata()).toMatchObject({
      ok: true,
      extractor: "youtube",
      metadata: {
        title: "New video title (oEmbed)",
        publication: "New Channel",
        type: "Video",
        warning: null,
      },
    });

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe(
      `http://localhost:3000/api/youtube/oembed?url=${encodeURIComponent(watchUrl(NEW_ID))}`,
    );
    expect(init?.headers).toEqual({ "x-api-token": "test-token" });
  });

  it("propagates the stale warning when the backend fails", async () => {
    staleYouTubePage();
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({ ok: false, error: { code: "INTERNAL", message: "x" } }),
        { status: 502 },
      ),
    );

    expect(await requestMetadata()).toMatchObject({
      ok: true,
      metadata: { title: "New video title", warning: STALE_WARNING },
    });
  });

  it("propagates the stale warning when the backend is unreachable", async () => {
    staleYouTubePage();
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));

    expect(await requestMetadata()).toMatchObject({
      ok: true,
      metadata: { warning: STALE_WARNING },
    });
  });

  it("skips the backend when no API token is saved", async () => {
    staleYouTubePage();
    fake.browser.storage.local.get.mockResolvedValue({
      settings: { backendUrl: "http://localhost:3000", apiToken: "" },
    });

    expect(await requestMetadata()).toMatchObject({
      ok: true,
      metadata: { warning: STALE_WARNING },
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("existing messages", () => {
  it("still answers GET_ACTIVE_PAGE without injecting", async () => {
    activeTab(ARTICLE, "How X works");

    const { keptOpen, response } = await send({ type: "GET_ACTIVE_PAGE" });

    expect(keptOpen).toBe(true);
    expect(response).toMatchObject({
      ok: true,
      page: { url: ARTICLE, title: "How X works", site: "generic" },
    });
    expect(fake.browser.scripting.executeScript).not.toHaveBeenCalled();
  });

  it.each([{ type: "UNKNOWN" }, null, "GET_PAGE_METADATA", { kind: "GET_PAGE_METADATA" }])(
    "ignores unrelated message %j",
    async (message) => {
      const { keptOpen } = await send(message);
      expect(keptOpen).toBe(false);
    },
  );
});

describe("GET_NOTION_SCHEMA and SAVE_PAGE", () => {
  const page = {
    title: "How X works",
    url: "https://example.com/x",
    type: "Blog",
    status: "Later",
    category: "Tech",
    nextAction: "Read & Summarize",
  };
  const PAGE_URL = "https://www.notion.so/Test-11111111222243338444555555555555";

  it("answers GET_NOTION_SCHEMA from the backend's schema endpoint", async () => {
    const { makeNotionSchema } = await import("../fixtures/notion");
    const schema = makeNotionSchema();
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ ok: true, schema }), { status: 200 }));

    const { keptOpen, response } = await send({ type: "GET_NOTION_SCHEMA" });

    expect(keptOpen).toBe(true);
    expect(response).toEqual({ ok: true, schema });
    expect(String(fetchMock.mock.calls[0]![0])).toBe("http://localhost:3000/api/notion/schema");
  });

  it("saves a page through the backend", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ ok: true, created: true, page: { id: "p1", url: PAGE_URL } }), {
        status: 201,
      }),
    );

    const { keptOpen, response } = await send({ type: "SAVE_PAGE", page });

    expect(keptOpen).toBe(true);
    expect(response).toEqual({ ok: true, page: { id: "p1", url: PAGE_URL } });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe("http://localhost:3000/api/pages");
    expect(JSON.parse(String(init?.body))).toEqual(page);
  });

  it("sends identical concurrent saves to the backend only once", async () => {
    let respond!: (response: Response) => void;
    fetchMock.mockImplementation(() => new Promise<Response>((resolve) => (respond = resolve)));

    const first = send({ type: "SAVE_PAGE", page });
    const second = send({ type: "SAVE_PAGE", page: { ...page } });
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    respond(
      new Response(JSON.stringify({ ok: true, created: true, page: { id: "p1", url: PAGE_URL } }), {
        status: 201,
      }),
    );

    const [a, b] = await Promise.all([first, second]);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(a.response).toEqual(b.response);

    // Once finished, a deliberate new save goes through again.
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ ok: true, created: true, page: { id: "p2", url: PAGE_URL } }), {
        status: 201,
      }),
    );
    await send({ type: "SAVE_PAGE", page });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("validates the page before contacting the backend", async () => {
    const { response } = await send({ type: "SAVE_PAGE", page: { ...page, rating: "⭐" } });

    expect(response).toMatchObject({ ok: false, uncertain: false, error: { code: "VALIDATION" } });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("ignores a SAVE_PAGE message without a page", async () => {
    const { keptOpen } = await send({ type: "SAVE_PAGE" });

    expect(keptOpen).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("CHECK_DUPLICATE and Save Anyway", () => {
  const page = {
    title: "How X works",
    url: "https://example.com/x",
    type: "Blog",
    status: "Later",
    category: "Tech",
    nextAction: "Read & Summarize",
  };
  const EXISTING = { id: "e1", url: "https://www.notion.so/Existing-e1", title: "Existing" };
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

  it("answers CHECK_DUPLICATE from the backend's duplicate endpoint", async () => {
    fetchMock.mockResolvedValue(
      reply({ ok: true, isDuplicate: true, normalizedUrl: page.url, page: EXISTING, matchCount: 1 }),
    );

    const { keptOpen, response } = await send({ type: "CHECK_DUPLICATE", url: page.url });

    expect(keptOpen).toBe(true);
    expect(response).toEqual({ ok: true, duplicate: EXISTING });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe("http://localhost:3000/api/check-duplicate");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({ url: page.url });
  });

  it("reports a failed check as an error, not as no duplicate", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));

    const { response } = await send({ type: "CHECK_DUPLICATE", url: page.url });

    expect(response).toMatchObject({ ok: false, error: { code: "BACKEND_UNAVAILABLE" } });
  });

  it("ignores a CHECK_DUPLICATE message without a URL", async () => {
    const { keptOpen } = await send({ type: "CHECK_DUPLICATE" });

    expect(keptOpen).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("passes the backend's 409 DUPLICATE through with the existing page", async () => {
    fetchMock.mockResolvedValue(
      reply({ ok: false, error: { code: "DUPLICATE", message: "Already saved.", existingPage: EXISTING } }, 409),
    );

    const { response } = await send({ type: "SAVE_PAGE", page });

    expect(response).toEqual({
      ok: false,
      uncertain: false,
      error: { code: "DUPLICATE", message: "Already saved." },
      existingPage: EXISTING,
    });
  });

  it("forwards allowDuplicate: true and keeps it apart from a normal save of the same page", async () => {
    const pending: Array<(r: Response) => void> = [];
    fetchMock.mockImplementation(() => new Promise<Response>((resolve) => pending.push(resolve)));

    const normal = send({ type: "SAVE_PAGE", page });
    const anyway = send({ type: "SAVE_PAGE", page: { ...page, allowDuplicate: true } });
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    for (const resolve of pending) {
      resolve(reply({ ok: true, created: true, page: { id: "p", url: EXISTING.url } }, 201));
    }
    await Promise.all([normal, anyway]);

    const bodies = fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init?.body)));
    expect(bodies).toContainEqual(page);
    expect(bodies).toContainEqual({ ...page, allowDuplicate: true });
  });
});

describe("GET_STATUS and the saved backend URL", () => {
  it("refuses a saved http:// URL on another computer without contacting it", async () => {
    fake.browser.storage.local.get.mockResolvedValue({
      settings: { backendUrl: "http://api.example.com", apiToken: "test-token" },
    });
    fake.browser.permissions.contains.mockResolvedValue(true);

    const { response } = await send({ type: "GET_STATUS" });

    expect(response).toMatchObject({ ok: false, error: expect.stringMatching(/HTTPS/) });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("checks an https backend's health and token", async () => {
    fake.browser.storage.local.get.mockResolvedValue({
      settings: { backendUrl: "https://api.example.com", apiToken: "test-token" },
    });
    fake.browser.permissions.contains.mockResolvedValue(true);
    fetchMock.mockImplementation(async (input) =>
      String(input).endsWith("/health")
        ? new Response(JSON.stringify({ ok: true, service: "second-brain-capture-api", version: "0.1.0" }))
        : new Response(JSON.stringify({ ok: true, authenticated: true })),
    );

    const { response } = await send({ type: "GET_STATUS" });

    expect(response).toMatchObject({
      ok: true,
      status: { backendUrl: "https://api.example.com", authenticated: true, health: { version: "0.1.0" } },
    });
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
      "https://api.example.com/health",
      "https://api.example.com/api/ping",
    ]);
  });
});

describe("message senders", () => {
  it.each([
    ["a script in a web page", { id: "test-extension-id", url: "https://evil.example/", tab: { id: 3 } }],
    ["another extension", { id: "other-extension", url: "chrome-extension://other-extension/page.html" }],
    ["a sender without a URL", { id: "test-extension-id" }],
  ])("ignores requests from %s", async (_label, sender) => {
    const { keptOpen, response } = await send({ type: "GET_STATUS" }, sender);

    expect(keptOpen).toBe(false);
    expect(response).toBeUndefined();
    expect(fake.browser.storage.local.get).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("answers the settings page, which runs in a tab", async () => {
    const { keptOpen } = await send(
      { type: "GET_STATUS" },
      { id: "test-extension-id", url: "chrome-extension://test-extension-id/options/options.html", tab: { id: 9 } },
    );
    expect(keptOpen).toBe(true);
  });
});
