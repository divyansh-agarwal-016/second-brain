import { beforeAll, describe, expect, it } from "vitest";
import { substackExtractor } from "../../src/extractors/substack";
import {
  disableNetwork,
  makeContext,
  makeSnapshot,
  node,
} from "../fixtures/snapshots";

beforeAll(disableNetwork);

const POST = "https://notesfromthefield.substack.com/p/why-we-write";

function postPage() {
  return makeSnapshot(`${POST}?utm_source=substack&utm_medium=email`, {
    documentTitle: "Why We Write - by Ann Lee - Notes from the Field",
    canonicalUrl: POST,
    meta: {
      "og:title": "Why We Write",
      "og:description": "On keeping a writing habit for ten years.",
      "og:image": "https://substackcdn.com/image/fetch/cover.jpg",
      "og:site_name": "Notes from the Field",
      "og:type": "article",
    },
  });
}

describe("substack extractor", () => {
  it("extracts a Substack post", async () => {
    const { context, fetchYouTubeOEmbed } = makeContext(postPage());

    expect(await substackExtractor.extract(context)).toEqual({
      title: "Why We Write",
      url: POST,
      type: "Blog",
      description: "On keeping a writing habit for ten years.",
      thumbnailUrl: "https://substackcdn.com/image/fetch/cover.jpg",
      publication: "Notes from the Field",
      warning: null,
    });
    expect(fetchYouTubeOEmbed).not.toHaveBeenCalled();
  });

  it("uses the canonical URL in place of the tracked active URL", async () => {
    const result = await substackExtractor.extract(makeContext(postPage()).context);
    expect(result.url).toBe(POST);
  });

  it("ignores a canonical URL on a different site", async () => {
    const snapshot = postPage();
    snapshot.canonicalUrl = "https://elsewhere.example/p/why-we-write";

    const result = await substackExtractor.extract(makeContext(snapshot).context);
    expect(result.url).toBe(POST);
  });

  it("uses the JSON-LD publisher when og:site_name is missing", async () => {
    const snapshot = postPage();
    delete snapshot.meta["og:site_name"];
    snapshot.jsonLd = [
      node({ types: ["NewsArticle"], publisher: "Notes from the Field (JSON-LD)" }),
    ];

    const result = await substackExtractor.extract(makeContext(snapshot).context);
    expect(result.publication).toBe("Notes from the Field (JSON-LD)");
  });

  it("derives the publication from the subdomain when metadata is missing", async () => {
    const result = await substackExtractor.extract(
      makeContext(makeSnapshot(POST)).context,
    );
    expect(result.publication).toBe("notesfromthefield");
  });

  it("names Substack itself as the publication on substack.com", async () => {
    const result = await substackExtractor.extract(
      makeContext(makeSnapshot("https://substack.com/home")).context,
    );
    expect(result.publication).toBe("Substack");
  });

  it("falls back to JSON-LD headline and description", async () => {
    const snapshot = makeSnapshot(POST, {
      documentTitle: "Ignored",
      jsonLd: [
        {
          types: ["NewsArticle"],
          headline: "Headline from JSON-LD",
          description: "Description from JSON-LD.",
        },
      ],
    });

    const result = await substackExtractor.extract(makeContext(snapshot).context);

    expect(result.title).toBe("Headline from JSON-LD");
    expect(result.description).toBe("Description from JSON-LD.");
  });

  it("strips the publication suffix from a tab-only title", async () => {
    const snapshot = makeSnapshot(POST, {
      documentTitle: "Why We Write - Notesfromthefield",
    });

    const result = await substackExtractor.extract(makeContext(snapshot).context);
    expect(result.title).toBe("Why We Write");
  });

  it("returns a usable result with no metadata at all", async () => {
    const snapshot = makeSnapshot(`${POST}?utm_source=x`);

    expect(await substackExtractor.extract(makeContext(snapshot).context)).toEqual({
      title: "Substack article",
      url: POST,
      type: "Blog",
      description: null,
      thumbnailUrl: null,
      publication: "notesfromthefield",
      warning: null,
    });
  });
});
