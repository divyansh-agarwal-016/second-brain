import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { collectPageSnapshot } from "../../src/extractors/collect-page-snapshot";
import { buildPageMetadataResponse, type MetadataTab } from "../../src/page/page-metadata";
import { STALE_WARNING } from "../../src/extractors/youtube";
import { disableNetwork, makeSnapshot } from "../fixtures/snapshots";

/**
 * Audit issue B3: after in-page navigation (pushState) on a generic site, the
 * URL and document.title follow the new page but og:title, the canonical link
 * and other <head> metadata can still describe the page first loaded. The
 * popup used to show and save the previous page's og:title.
 *
 * These tests run the real pipeline: snapshot validation, extractor selection
 * and extraction, as the background does for the popup.
 */

beforeAll(disableNetwork);
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const FIRST = "https://app.example.com/guides/first";
const SECOND = "https://app.example.com/guides/second";

function tab(url: string, title: string): MetadataTab {
  return { id: 3, url, title };
}

async function extract(snapshot: unknown, activeTab: MetadataTab) {
  const response = await buildPageMetadataResponse(activeTab, {
    collectSnapshot: vi.fn(async () => snapshot),
    fetchYouTubeOEmbed: vi.fn(async () => null),
  });
  if (!response.ok) throw new Error(`metadata failed: ${JSON.stringify(response)}`);
  // The page's own snapshot must reach the extractor; the tab-only fallback
  // would bypass the code under test.
  expect(response.snapshotSource).toBe("page");
  return response;
}

/** What the audit's SPA page looked like after its pushState to /second. */
function navigatedSnapshot(meta: Record<string, string>, canonicalUrl: string | null = null, url = SECOND) {
  return makeSnapshot(url, {
    loadedUrl: FIRST,
    documentTitle: "Second guide",
    canonicalUrl,
    meta,
  });
}

const STALE_HEAD = {
  "og:title": "First guide",
  "og:description": "About the first guide.",
  "og:image": "https://app.example.com/first.png",
  "og:site_name": "Example Guides",
};

describe("B3: generic SPA navigation with stale head metadata", () => {
  it("uses document.title, not the stale og:title (the audit's failing case: no og:url, no canonical)", async () => {
    const { metadata, extractor } = await extract(
      navigatedSnapshot(STALE_HEAD),
      tab(SECOND, "Second guide"),
    );

    expect(extractor).toBe("generic");
    expect(metadata.title).toBe("Second guide");
    expect(metadata.url).toBe(SECOND);
  });

  it("drops the stale description and image but keeps the site name", async () => {
    const { metadata } = await extract(navigatedSnapshot(STALE_HEAD), tab(SECOND, "Second guide"));

    expect(metadata.description).toBeNull();
    expect(metadata.thumbnailUrl).toBeNull();
    expect(metadata.publication).toBe("Example Guides");
    expect(metadata.warning).toBeNull();
  });

  it("does not save the previous page's address from a stale canonical link or og:url", async () => {
    const withCanonical = await extract(
      navigatedSnapshot({ ...STALE_HEAD, "og:url": FIRST }, FIRST, `${SECOND}?utm_source=nav`),
      tab(`${SECOND}?utm_source=nav`, "Second guide"),
    );

    expect(withCanonical.metadata.url).toBe(SECOND);
    expect(withCanonical.metadata.title).toBe("Second guide");
  });

  it("ignores stale JSON-LD headlines too", async () => {
    const snapshot = makeSnapshot(SECOND, {
      loadedUrl: FIRST,
      documentTitle: "Second guide",
      jsonLd: [{ types: ["Article"], headline: "First guide", url: FIRST }],
    });

    expect((await extract(snapshot, tab(SECOND, "Second guide"))).metadata.title).toBe("Second guide");
  });

  it("trusts the head when the site updated og:url to the current page", async () => {
    const { metadata } = await extract(
      navigatedSnapshot({
        "og:title": "Second guide, in depth",
        "og:description": "About the second guide.",
        "og:url": SECOND,
        "og:site_name": "Example Guides",
      }),
      tab(SECOND, "Second guide"),
    );

    expect(metadata.title).toBe("Second guide, in depth");
    expect(metadata.description).toBe("About the second guide.");
  });

  it("trusts the head when the canonical link names the current page without its query", async () => {
    const { metadata } = await extract(
      makeSnapshot(`${SECOND}?tab=2`, {
        loadedUrl: FIRST,
        documentTitle: "Second guide | Example Guides",
        canonicalUrl: `${SECOND}/`,
        meta: { "og:title": "Second guide" },
      }),
      tab(`${SECOND}?tab=2`, "Second guide | Example Guides"),
    );

    expect(metadata.title).toBe("Second guide");
    expect(metadata.url).toBe(SECOND + "/");
  });
});

describe("B3: normal page loads keep the existing extraction", () => {
  it("prefers og:title, og:description and the canonical URL when nothing navigated", async () => {
    const { metadata } = await extract(
      makeSnapshot(`${FIRST}?utm_source=hn`, {
        loadedUrl: `${FIRST}?utm_source=hn`,
        documentTitle: "First guide | Example Guides",
        canonicalUrl: FIRST,
        meta: STALE_HEAD,
      }),
      tab(`${FIRST}?utm_source=hn`, "First guide | Example Guides"),
    );

    expect(metadata).toMatchObject({
      title: "First guide",
      url: FIRST,
      description: "About the first guide.",
      thumbnailUrl: "https://app.example.com/first.png",
    });
  });

  it("treats a fragment-only change (an in-page anchor) as the same page", async () => {
    const { metadata } = await extract(
      makeSnapshot(`${FIRST}#part-2`, { loadedUrl: FIRST, documentTitle: "First guide | Example Guides", meta: STALE_HEAD }),
      tab(`${FIRST}#part-2`, "First guide | Example Guides"),
    );

    expect(metadata.title).toBe("First guide");
    expect(metadata.description).toBe("About the first guide.");
  });

  it("keeps the existing behaviour when the load URL is unknown", async () => {
    const { metadata } = await extract(
      makeSnapshot(SECOND, { documentTitle: "Second guide", meta: STALE_HEAD }),
      tab(SECOND, "Second guide"),
    );

    expect(metadata.title).toBe("First guide");
  });
});

describe("B3: the snapshot carries the load URL from the page", () => {
  function stubPage(href: string, loadedName: string | null, title: string) {
    vi.stubGlobal("location", { href, pathname: new URL(href).pathname });
    vi.stubGlobal("document", { title, querySelector: () => null, querySelectorAll: () => [] });
    vi.stubGlobal("performance", {
      getEntriesByType: (type: string) => (type === "navigation" && loadedName ? [{ name: loadedName }] : []),
    });
  }

  it("records the navigation entry's URL, which pushState does not change", async () => {
    stubPage(SECOND, FIRST, "Second guide");
    const snapshot = collectPageSnapshot();

    expect(snapshot.url).toBe(SECOND);
    expect(snapshot.loadedUrl).toBe(FIRST);
    // ...and the validated snapshot keeps it, so the extractor sees the navigation.
    snapshot.meta = { "og:title": "First guide" };
    expect((await extract(snapshot, tab(SECOND, "Second guide"))).metadata.title).toBe("Second guide");
  });

  it("records null when the browser has no navigation entry", () => {
    stubPage(SECOND, null, "Second guide");
    expect(collectPageSnapshot().loadedUrl).toBeNull();
  });

  it("records null instead of failing when the Performance API is missing", () => {
    stubPage(SECOND, null, "Second guide");
    vi.stubGlobal("performance", undefined);
    expect(collectPageSnapshot().loadedUrl).toBeNull();
  });
});

describe("B3: YouTube SPA navigation is unchanged", () => {
  const watch = (id: string) => `https://www.youtube.com/watch?v=${id}`;

  it("still uses the live title and flags the stale head through the YouTube extractor", async () => {
    const snapshot = makeSnapshot(watch("NEWvideo001"), {
      loadedUrl: watch("OLDvideo001"),
      documentTitle: "New video title - YouTube",
      canonicalUrl: watch("OLDvideo001"),
      meta: { "og:title": "Old video title", "og:description": "Old description." },
      youtube: { liveTitle: "New video title", channelName: "New Channel" },
    });

    const { metadata, extractor } = await extract(snapshot, tab(watch("NEWvideo001"), "New video title - YouTube"));

    expect(extractor).toBe("youtube");
    expect(metadata.title).toBe("New video title");
    expect(metadata.url).toBe(watch("NEWvideo001"));
    expect(metadata.description).toBeNull();
    expect(metadata.warning).toBe(STALE_WARNING);
  });

  it("extracts a consistent watch page after navigation as before", async () => {
    const snapshot = makeSnapshot(`${watch("NEWvideo001")}&pp=abc&t=42`, {
      loadedUrl: watch("OLDvideo001"),
      documentTitle: "New video title - YouTube",
      canonicalUrl: watch("NEWvideo001"),
      meta: { "og:title": "New video title", "og:description": "New description." },
      youtube: { liveTitle: "New video title", channelName: "New Channel" },
    });

    const { metadata } = await extract(snapshot, tab(`${watch("NEWvideo001")}&pp=abc&t=42`, "New video title - YouTube"));

    expect(metadata).toMatchObject({
      title: "New video title",
      url: watch("NEWvideo001"),
      description: "New description.",
      warning: null,
    });
  });
});
