import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { YouTubeOEmbedMetadata } from "@sbc/shared";
import { genericExtractor } from "../src/extractors/generic";
import { STALE_WARNING } from "../src/extractors/youtube";
import {
  BOT_CHECK_WARNING,
  buildPageMetadataResponse,
  isBotCheckTitle,
  type MetadataTab,
  type PageMetadataDeps,
} from "../src/page/page-metadata";
import { disableNetwork, makeSnapshot } from "./fixtures/snapshots";

beforeAll(disableNetwork);
afterEach(() => {
  vi.restoreAllMocks();
});

const ARTICLE = "https://blog.example.com/posts/how-x-works";
const NEW_ID = "NEWvideo001";
const OLD_ID = "OLDvideo001";
const watchUrl = (id: string) => `https://www.youtube.com/watch?v=${id}`;

function deps(
  snapshot: unknown,
  oEmbed: YouTubeOEmbedMetadata | null = null,
): PageMetadataDeps & {
  collectSnapshot: ReturnType<typeof vi.fn>;
  fetchYouTubeOEmbed: ReturnType<typeof vi.fn>;
} {
  return {
    collectSnapshot: vi.fn(async (_tabId: number) => snapshot),
    fetchYouTubeOEmbed: vi.fn(async (_url: string) => oEmbed),
  };
}

function articleSnapshot(url = `${ARTICLE}?utm_source=hn`) {
  return makeSnapshot(url, {
    documentTitle: "How X works | Example Blog",
    canonicalUrl: ARTICLE,
    meta: {
      "og:title": "How X Works",
      "og:description": "A deep dive into X.",
      "og:site_name": "Example Blog",
    },
  });
}

const articleTab: MetadataTab = {
  id: 7,
  url: `${ARTICLE}?utm_source=hn`,
  title: "How X works | Example Blog",
};

/** A watch page after in-page navigation from OLD_ID to NEW_ID. */
function staleYouTubeSnapshot() {
  return makeSnapshot(watchUrl(NEW_ID), {
    documentTitle: "New video title - YouTube",
    canonicalUrl: watchUrl(OLD_ID),
    meta: { "og:title": "Old video title", "og:description": "Old description." },
    youtube: { liveTitle: "New video title", channelName: "New Channel" },
  });
}

const youtubeTab: MetadataTab = {
  id: 9,
  url: watchUrl(NEW_ID),
  title: "New video title - YouTube",
};

describe("buildPageMetadataResponse: successful collection", () => {
  it("collects the snapshot from the tab and runs the matching extractor", async () => {
    const d = deps(articleSnapshot());

    expect(await buildPageMetadataResponse(articleTab, d)).toEqual({
      ok: true,
      extractor: "generic",
      snapshotSource: "page",
      metadata: {
        title: "How X Works",
        url: ARTICLE,
        type: "Blog",
        description: "A deep dive into X.",
        thumbnailUrl: null,
        publication: "Example Blog",
        warning: null,
      },
    });
    expect(d.collectSnapshot).toHaveBeenCalledExactlyOnceWith(7);
    expect(d.fetchYouTubeOEmbed).not.toHaveBeenCalled();
  });

  it.each([
    ["https://medium.com/@jane/post-1a2b", "medium"],
    ["https://notes.substack.com/p/post", "substack"],
    [watchUrl("aBcDeFgHiJ1"), "youtube"],
    ["https://blog.example.com/post", "generic"],
  ])("selects the registry extractor for %s", async (url, extractor) => {
    const snapshot = makeSnapshot(url, {
      documentTitle: "Title",
      youtube: { liveTitle: "Title" },
    });

    const response = await buildPageMetadataResponse(
      { id: 1, url, title: "Title" },
      deps(snapshot),
    );

    expect(response).toMatchObject({ ok: true, extractor, snapshotSource: "page" });
  });

  it("accepts a snapshot whose URL differs from the tab's only by fragment", async () => {
    const response = await buildPageMetadataResponse(
      { ...articleTab, url: `${ARTICLE}?utm_source=hn#comments` },
      deps(articleSnapshot()),
    );

    expect(response).toMatchObject({ ok: true, snapshotSource: "page" });
  });
});

describe("buildPageMetadataResponse: fallback to tab data", () => {
  it("falls back to the tab's title and URL when injection fails", async () => {
    const d = deps(null);
    d.collectSnapshot.mockRejectedValueOnce(new Error("Cannot access contents of the page."));

    expect(await buildPageMetadataResponse(articleTab, d)).toEqual({
      ok: true,
      extractor: "generic",
      snapshotSource: "tab",
      metadata: {
        title: "How X works | Example Blog",
        url: ARTICLE,
        type: "Blog",
        description: null,
        thumbnailUrl: null,
        publication: "blog.example.com",
        warning: null,
      },
    });
  });

  it.each([
    ["undefined", undefined],
    ["null", null],
    ["a string", "<html>"],
    ["a malformed object", { url: 5, documentTitle: [] }],
  ])("falls back when injection returns %s", async (_label, result) => {
    const response = await buildPageMetadataResponse(articleTab, deps(result));

    expect(response).toMatchObject({
      ok: true,
      snapshotSource: "tab",
      metadata: { title: "How X works | Example Blog", url: ARTICLE, type: "Blog" },
    });
  });

  it("discards a snapshot taken from a different document", async () => {
    // The tab navigated between the tab query and the injection.
    const response = await buildPageMetadataResponse(
      articleTab,
      deps(articleSnapshot("https://blog.example.com/posts/another-post")),
    );

    expect(response).toMatchObject({ ok: true, snapshotSource: "tab" });
  });

  it("falls back without injecting when the tab has no id", async () => {
    const d = deps(articleSnapshot());
    const response = await buildPageMetadataResponse(
      { url: articleTab.url, title: articleTab.title },
      d,
    );

    expect(d.collectSnapshot).not.toHaveBeenCalled();
    expect(response).toMatchObject({ ok: true, snapshotSource: "tab" });
  });

  it("uses a placeholder title when the tab has none and injection fails", async () => {
    const response = await buildPageMetadataResponse(
      { id: 3, url: ARTICLE },
      deps(undefined),
    );

    expect(response).toMatchObject({
      ok: true,
      snapshotSource: "tab",
      metadata: { title: "Untitled page" },
    });
  });
});

describe("buildPageMetadataResponse: pages that cannot be extracted", () => {
  it("reports a missing active tab", async () => {
    const d = deps(articleSnapshot());

    expect(await buildPageMetadataResponse(undefined, d)).toEqual({
      ok: false,
      error: {
        code: "NO_ACTIVE_TAB",
        message: "No active tab was found. Open a web page and try again.",
      },
    });
    expect(d.collectSnapshot).not.toHaveBeenCalled();
  });

  it("reports a tab whose URL is not exposed", async () => {
    const response = await buildPageMetadataResponse({ id: 1, title: "New tab" }, deps(null));
    expect(response).toMatchObject({ ok: false, error: { code: "TAB_URL_UNAVAILABLE" } });
  });

  it.each([
    "chrome://extensions",
    "about:addons",
    "moz-extension://abc/popup.html",
    "file:///home/user/page.html",
  ])("does not inject into unsupported page %s", async (url) => {
    const d = deps(articleSnapshot());

    const response = await buildPageMetadataResponse({ id: 1, url, title: "x" }, d);

    expect(response).toMatchObject({ ok: false, error: { code: "UNSUPPORTED_PAGE" } });
    expect(d.collectSnapshot).not.toHaveBeenCalled();
  });

  it("reports an extractor failure without throwing", async () => {
    vi.spyOn(genericExtractor, "extract").mockRejectedValueOnce(new Error("boom"));

    expect(await buildPageMetadataResponse(articleTab, deps(articleSnapshot()))).toEqual({
      ok: false,
      error: {
        code: "EXTRACTION_FAILED",
        message: "Could not extract page details: boom",
      },
    });
  });
});

describe("buildPageMetadataResponse: YouTube oEmbed", () => {
  const newOEmbed: YouTubeOEmbedMetadata = {
    title: "New video title (oEmbed)",
    thumbnailUrl: `https://i.ytimg.com/vi/${NEW_ID}/hqdefault.jpg`,
    authorName: "New Channel",
    providerName: "YouTube",
  };

  it("uses the backend oEmbed result for a stale page", async () => {
    const d = deps(staleYouTubeSnapshot(), newOEmbed);

    const response = await buildPageMetadataResponse(youtubeTab, d);

    expect(d.fetchYouTubeOEmbed).toHaveBeenCalledExactlyOnceWith(watchUrl(NEW_ID));
    expect(response).toMatchObject({
      ok: true,
      extractor: "youtube",
      metadata: {
        title: "New video title (oEmbed)",
        url: watchUrl(NEW_ID),
        type: "Video",
        description: null,
        warning: null,
      },
    });
  });

  it("propagates the stale-metadata warning when oEmbed returns nothing", async () => {
    const response = await buildPageMetadataResponse(
      youtubeTab,
      deps(staleYouTubeSnapshot(), null),
    );

    expect(response).toMatchObject({
      ok: true,
      metadata: { title: "New video title", type: "Video", warning: STALE_WARNING },
    });
  });

  it("treats an oEmbed exception as no result rather than failing extraction", async () => {
    const d = deps(staleYouTubeSnapshot());
    d.fetchYouTubeOEmbed.mockRejectedValueOnce(new Error("backend down"));

    const response = await buildPageMetadataResponse(youtubeTab, d);

    expect(response).toMatchObject({
      ok: true,
      metadata: { title: "New video title", warning: STALE_WARNING },
    });
  });

  it("does not call oEmbed for a fresh, consistent YouTube page", async () => {
    const snapshot = makeSnapshot(watchUrl(NEW_ID), {
      documentTitle: "New video title - YouTube",
      canonicalUrl: watchUrl(NEW_ID),
      meta: { "og:title": "New video title" },
      youtube: { liveTitle: "New video title" },
    });
    const d = deps(snapshot, newOEmbed);

    const response = await buildPageMetadataResponse(youtubeTab, d);

    expect(d.fetchYouTubeOEmbed).not.toHaveBeenCalled();
    expect(response).toMatchObject({ ok: true, metadata: { title: "New video title" } });
  });

  it("uses oEmbed to title a YouTube video when the page could not be read", async () => {
    const d = deps(undefined, newOEmbed);

    const response = await buildPageMetadataResponse({ id: 9, url: watchUrl(NEW_ID) }, d);

    expect(d.fetchYouTubeOEmbed).toHaveBeenCalledOnce();
    expect(response).toMatchObject({
      ok: true,
      snapshotSource: "tab",
      metadata: { title: "New video title (oEmbed)", type: "Video" },
    });
  });
});

describe("buildPageMetadataResponse: bot-check pages (audit B11)", () => {
  const MEDIUM = "https://medium.com/@someone/an-article-a64152b37c35";

  it.each([
    ["the audit's Medium case", MEDIUM, "Attention Required! | Cloudflare"],
    ["a custom-domain blog", "https://netflixtechblog.com/a-post-ac6483b52a51", "Attention Required! | Cloudflare"],
    ["Cloudflare's interstitial", ARTICLE, "Just a moment..."],
  ])("warns instead of silently offering %s for saving", async (_label, url, title) => {
    const response = await buildPageMetadataResponse(
      { id: 1, url, title },
      deps(makeSnapshot(url, { documentTitle: title })),
    );

    expect(response.ok).toBe(true);
    if (!response.ok) return;
    expect(response.metadata.title).toBe(title);
    expect(response.metadata.warning).toBe(BOT_CHECK_WARNING);
  });

  it("warns when only the tab title shows the check (page unreadable)", async () => {
    const response = await buildPageMetadataResponse(
      { id: 1, url: MEDIUM, title: "Just a moment…" },
      { collectSnapshot: vi.fn(async () => { throw new Error("blocked"); }), fetchYouTubeOEmbed: vi.fn(async () => null) },
    );

    expect(response.ok && response.metadata.warning).toBe(BOT_CHECK_WARNING);
  });

  it("leaves real articles alone, including ones about bot checks", async () => {
    const response = await buildPageMetadataResponse(
      { id: 1, url: ARTICLE, title: "How X works | Example Blog" },
      deps(articleSnapshot(ARTICLE)),
    );
    expect(response.ok && response.metadata.warning).toBeNull();

    expect(isBotCheckTitle("Why 'Attention Required! | Cloudflare' pages appear")).toBe(false);
    expect(isBotCheckTitle("Just a moment of silence")).toBe(false);
    expect(isBotCheckTitle("")).toBe(false);
    expect(isBotCheckTitle(null)).toBe(false);
  });
});
