import { beforeAll, describe, expect, it } from "vitest";
import { mediumExtractor } from "../../src/extractors/medium";
import { disableNetwork, makeContext, makeSnapshot } from "../fixtures/snapshots";

beforeAll(disableNetwork);

const ARTICLE = "https://medium.com/@jane/understanding-event-loops-3f2a1b";

function articlePage() {
  return makeSnapshot(`${ARTICLE}?source=rss&utm_source=twitter&utm_medium=social`, {
    documentTitle: "Understanding Event Loops | by Jane Doe | Medium",
    canonicalUrl: ARTICLE,
    meta: {
      "og:title": "Understanding Event Loops",
      "og:description": "How JavaScript schedules work, step by step.",
      "og:image": "https://miro.medium.com/v2/resize:fit:1200/cover.png",
      "og:site_name": "Medium",
      "og:type": "article",
    },
    jsonLd: [
      {
        types: ["NewsArticle"],
        headline: "Understanding Event Loops",
        url: ARTICLE,
        publisher: "Medium",
      },
    ],
  });
}

describe("medium extractor", () => {
  it("extracts a Medium article", async () => {
    const { context, fetchYouTubeOEmbed } = makeContext(articlePage());

    expect(await mediumExtractor.extract(context)).toEqual({
      title: "Understanding Event Loops",
      url: ARTICLE,
      type: "Blog",
      description: "How JavaScript schedules work, step by step.",
      thumbnailUrl: "https://miro.medium.com/v2/resize:fit:1200/cover.png",
      publication: "Medium",
      warning: null,
    });
    expect(fetchYouTubeOEmbed).not.toHaveBeenCalled();
  });

  it("uses the publication's og:site_name on a Medium subdomain", async () => {
    const url = "https://engineering.medium.com/scaling-our-queue-9a8b7c";
    const snapshot = makeSnapshot(url, {
      documentTitle: "Scaling our queue | Medium Engineering",
      canonicalUrl: url,
      meta: {
        "og:title": "Scaling our queue",
        "og:site_name": "Medium Engineering",
      },
    });

    const result = await mediumExtractor.extract(makeContext(snapshot).context);

    expect(result).toMatchObject({
      title: "Scaling our queue",
      url,
      type: "Blog",
      publication: "Medium Engineering",
    });
  });

  it("uses the canonical URL in place of the tracked active URL", async () => {
    const result = await mediumExtractor.extract(makeContext(articlePage()).context);
    expect(result.url).toBe(ARTICLE);
  });

  it("ignores a canonical URL on a different site", async () => {
    const snapshot = articlePage();
    snapshot.canonicalUrl = "https://elsewhere.example/understanding-event-loops";
    for (const structured of snapshot.jsonLd) {
      structured.url = null;
    }

    const result = await mediumExtractor.extract(makeContext(snapshot).context);

    // Falls back to the active URL with tracking removed; `source` is kept.
    expect(result.url).toBe(`${ARTICLE}?source=rss`);
  });

  it("falls back to twitter:title and twitter:description", async () => {
    const snapshot = makeSnapshot(ARTICLE, {
      documentTitle: "Ignored | Medium",
      meta: {
        "twitter:title": "Title from Twitter card",
        "twitter:description": "Description from Twitter card.",
      },
    });

    const result = await mediumExtractor.extract(makeContext(snapshot).context);

    expect(result.title).toBe("Title from Twitter card");
    expect(result.description).toBe("Description from Twitter card.");
  });

  it("falls back to JSON-LD headline, description and image", async () => {
    const snapshot = makeSnapshot(ARTICLE, {
      documentTitle: "Ignored | Medium",
      jsonLd: [
        {
          types: ["NewsArticle"],
          headline: "Headline from JSON-LD",
          description: "Description from JSON-LD.",
          image: "https://miro.medium.com/jsonld.png",
        },
      ],
    });

    const result = await mediumExtractor.extract(makeContext(snapshot).context);

    expect(result).toMatchObject({
      title: "Headline from JSON-LD",
      description: "Description from JSON-LD.",
      thumbnailUrl: "https://miro.medium.com/jsonld.png",
    });
  });

  it("strips the Medium suffix from a tab-only title", async () => {
    // Script injection failed: only the tab title is available.
    const snapshot = makeSnapshot(ARTICLE, {
      documentTitle: "Understanding Event Loops | by Jane Doe | Medium",
    });

    const result = await mediumExtractor.extract(makeContext(snapshot).context);

    expect(result.title).toContain("Understanding Event Loops");
    expect(result.title).not.toMatch(/Medium$/);
    expect(result.type).toBe("Blog");
  });

  it("returns a usable result with no metadata at all", async () => {
    const snapshot = makeSnapshot(`${ARTICLE}?utm_source=x`);

    expect(await mediumExtractor.extract(makeContext(snapshot).context)).toEqual({
      title: "Medium article",
      url: ARTICLE,
      type: "Blog",
      description: null,
      thumbnailUrl: null,
      publication: "Medium",
      warning: null,
    });
  });
});
