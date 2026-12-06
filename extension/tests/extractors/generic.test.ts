import { beforeAll, describe, expect, it } from "vitest";
import { genericExtractor } from "../../src/extractors/generic";
import { disableNetwork, makeContext, makeSnapshot } from "../fixtures/snapshots";

beforeAll(disableNetwork);

const ARTICLE = "https://blog.example.com/posts/how-x-works";
const TRACKED = `${ARTICLE}?utm_source=hn&ref=home`;

describe("generic extractor: Open Graph", () => {
  it("extracts Open Graph metadata", async () => {
    const snapshot = makeSnapshot(TRACKED, {
      documentTitle: "How X works | Example Blog",
      canonicalUrl: ARTICLE,
      meta: {
        "og:title": "How X Works",
        "og:description": "A deep dive into X.",
        "og:image": "/img/cover.png",
        "og:site_name": "Example Blog",
        description: "Plain meta description.",
      },
    });
    const { context, fetchYouTubeOEmbed } = makeContext(snapshot);

    expect(await genericExtractor.extract(context)).toEqual({
      title: "How X Works",
      url: ARTICLE,
      type: "Blog",
      description: "A deep dive into X.",
      thumbnailUrl: "https://blog.example.com/img/cover.png",
      publication: "Example Blog",
      warning: null,
    });
    expect(fetchYouTubeOEmbed).not.toHaveBeenCalled();
  });

  it("prefers og:title over document.title", async () => {
    const snapshot = makeSnapshot(ARTICLE, {
      documentTitle: "Document title",
      meta: { "og:title": "OG title" },
    });

    const result = await genericExtractor.extract(makeContext(snapshot).context);
    expect(result.title).toBe("OG title");
  });

  it("falls back to Twitter card metadata", async () => {
    const snapshot = makeSnapshot(ARTICLE, {
      documentTitle: "Document title",
      meta: {
        "twitter:title": "Twitter title",
        "twitter:description": "Twitter description.",
        "twitter:image": "https://cdn.example.net/t.png",
      },
    });

    expect(await genericExtractor.extract(makeContext(snapshot).context)).toMatchObject({
      title: "Twitter title",
      description: "Twitter description.",
      thumbnailUrl: "https://cdn.example.net/t.png",
    });
  });
});

describe("generic extractor: standard HTML metadata", () => {
  it("uses document.title, meta description and a relative canonical URL", async () => {
    const snapshot = makeSnapshot(TRACKED, {
      documentTitle: "How X works",
      canonicalUrl: "/posts/how-x-works",
      meta: { description: "Plain meta description." },
    });

    expect(await genericExtractor.extract(makeContext(snapshot).context)).toEqual({
      title: "How X works",
      url: ARTICLE,
      type: "Blog",
      description: "Plain meta description.",
      thumbnailUrl: null,
      publication: "blog.example.com",
      warning: null,
    });
  });

  it("uses application-name as the publication", async () => {
    const snapshot = makeSnapshot(ARTICLE, {
      documentTitle: "How X works",
      meta: { "application-name": "Example Blog" },
    });

    const result = await genericExtractor.extract(makeContext(snapshot).context);
    expect(result.publication).toBe("Example Blog");
  });

  it("drops www from a hostname publication", async () => {
    const snapshot = makeSnapshot("https://www.example.com/post", {
      documentTitle: "Post",
    });

    const result = await genericExtractor.extract(makeContext(snapshot).context);
    expect(result.publication).toBe("example.com");
  });

  it("ignores a canonical URL on a different site", async () => {
    const snapshot = makeSnapshot(TRACKED, {
      documentTitle: "How X works",
      canonicalUrl: "https://evil.test/phish",
    });

    const result = await genericExtractor.extract(makeContext(snapshot).context);
    expect(result.url).toBe(`${ARTICLE}?ref=home`);
  });

  it("rejects non-http image URLs", async () => {
    const snapshot = makeSnapshot(ARTICLE, {
      documentTitle: "How X works",
      meta: { "og:image": "javascript:alert(1)" },
    });

    const result = await genericExtractor.extract(makeContext(snapshot).context);
    expect(result.thumbnailUrl).toBeNull();
  });

  it("truncates very long titles and descriptions", async () => {
    const snapshot = makeSnapshot(ARTICLE, {
      documentTitle: "T".repeat(500),
      meta: { description: "d".repeat(1_500) },
    });

    const result = await genericExtractor.extract(makeContext(snapshot).context);

    expect(result.title).toHaveLength(300);
    expect(result.title.endsWith("…")).toBe(true);
    expect(result.description).toHaveLength(1_000);
    expect(result.description?.endsWith("…")).toBe(true);
  });

  it("collapses whitespace in titles", async () => {
    const snapshot = makeSnapshot(ARTICLE, {
      documentTitle: "  How\n   X\tworks  ",
    });

    const result = await genericExtractor.extract(makeContext(snapshot).context);
    expect(result.title).toBe("How X works");
  });
});

describe("generic extractor: JSON-LD", () => {
  it("uses a single article node", async () => {
    // Collector output for one <script type="application/ld+json"> BlogPosting.
    const snapshot = makeSnapshot(TRACKED, {
      documentTitle: "How X works | Example Blog",
      jsonLd: {
        types: ["BlogPosting"],
        headline: "How X Works (JSON-LD)",
        description: "Structured description.",
        image: "https://cdn.example.net/jsonld.png",
        url: ARTICLE,
        publisher: "Example Publishing",
      },
    });

    expect(await genericExtractor.extract(makeContext(snapshot).context)).toMatchObject({
      title: "How X Works (JSON-LD)",
      url: ARTICLE,
      description: "Structured description.",
      thumbnailUrl: "https://cdn.example.net/jsonld.png",
      publication: "Example Publishing",
      type: "Blog",
    });
  });

  /**
   * Collector output for a common Yoast/WordPress-style @graph:
   *
   *   [{ "@type": "WebSite", "name": "Example Blog", "url": "https://blog.example.com/",
   *      "description": "Notes on systems" },
   *    { "@type": "BlogPosting", "headline": "How X works", "url": "<article>",
   *      "description": "What X does and why." }]
   *
   * The collector keeps the first `name`, `description` and `url` it sees in
   * any node, so the WebSite node's values win.
   */
  function graphPage() {
    return makeSnapshot(TRACKED, {
      documentTitle: "How X works | Example Blog",
      jsonLd: {
        types: ["WebSite", "BlogPosting"],
        headline: "How X works",
        name: "Example Blog",
        description: "Notes on systems",
        url: "https://blog.example.com/",
      },
    });
  }

  it("takes the title from the article headline in a @graph", async () => {
    const result = await genericExtractor.extract(makeContext(graphPage()).context);
    expect(result.title).toBe("How X works");
  });

  it("does not replace the article URL with the WebSite URL from a @graph", async () => {
    const result = await genericExtractor.extract(makeContext(graphPage()).context);
    expect(result.url).toBe(`${ARTICLE}?ref=home`);
  });

  it("does not use the WebSite tagline as the article description", async () => {
    const result = await genericExtractor.extract(makeContext(graphPage()).context);
    expect(result.description).not.toBe("Notes on systems");
  });

  it("does not use an Organization name as the article title", async () => {
    // Only an Organization node is present; the real title is document.title.
    const snapshot = makeSnapshot(ARTICLE, {
      documentTitle: "How X works",
      jsonLd: {
        types: ["Organization"],
        name: "Example Inc.",
        url: "https://blog.example.com/",
      },
    });

    const result = await genericExtractor.extract(makeContext(snapshot).context);
    expect(result.title).toBe("How X works");
  });
});

describe("generic extractor: microdata", () => {
  it("uses article microdata", async () => {
    const snapshot = makeSnapshot(TRACKED, {
      documentTitle: "Document title",
      microdata: {
        headline: "Microdata headline",
        description: "Microdata description.",
        image: "https://cdn.example.net/md.png",
        url: ARTICLE,
      },
    });

    expect(await genericExtractor.extract(makeContext(snapshot).context)).toMatchObject({
      title: "Microdata headline",
      description: "Microdata description.",
      thumbnailUrl: "https://cdn.example.net/md.png",
      url: ARTICLE,
    });
  });

  it("does not replace the article URL with an unrelated itemprop=url link", async () => {
    // The first [itemprop="url"] on many blogs is the author's profile link.
    const snapshot = makeSnapshot(ARTICLE, {
      documentTitle: "How X works",
      microdata: { url: "https://blog.example.com/authors/jane" },
    });

    const result = await genericExtractor.extract(makeContext(snapshot).context);
    expect(result.url).toBe(ARTICLE);
  });
});

describe("generic extractor: missing metadata", () => {
  it("returns a usable result with no metadata at all", async () => {
    const { context, fetchYouTubeOEmbed } = makeContext(makeSnapshot(TRACKED));

    expect(await genericExtractor.extract(context)).toEqual({
      title: "Untitled page",
      url: `${ARTICLE}?ref=home`,
      type: "Blog",
      description: null,
      thumbnailUrl: null,
      publication: "blog.example.com",
      warning: null,
    });
    expect(fetchYouTubeOEmbed).not.toHaveBeenCalled();
  });

  it("uses the tab title when the snapshot title is empty", async () => {
    const { context } = makeContext(makeSnapshot(ARTICLE), {
      tabTitle: "Title from the tab",
    });

    const result = await genericExtractor.extract(context);
    expect(result.title).toBe("Title from the tab");
  });
});
