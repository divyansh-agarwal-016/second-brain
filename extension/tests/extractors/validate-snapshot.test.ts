import { describe, expect, it } from "vitest";
import {
  isSameDocument,
  parsePageSnapshot,
} from "../../src/extractors/validate-snapshot";
import { makeSnapshot } from "../fixtures/snapshots";

const URL_A = "https://blog.example.com/posts/how-x-works";

describe("parsePageSnapshot", () => {
  it("accepts a well-formed collector snapshot unchanged", () => {
    const snapshot = makeSnapshot(URL_A, {
      documentTitle: "How X works",
      canonicalUrl: URL_A,
      meta: { "og:title": "How X works", description: "About X." },
      jsonLd: [{ types: ["BlogPosting"], headline: "How X works", url: URL_A }],
      microdata: [{ types: ["https://schema.org/Person"], name: "Jane" }],
      youtube: { liveTitle: null, hasPodcastMarker: false },
    });

    expect(parsePageSnapshot(snapshot)).toEqual(snapshot);
  });

  it.each([
    ["undefined", undefined],
    ["null", null],
    ["a string", "snapshot"],
    ["an array", [{ url: URL_A, documentTitle: "" }]],
    ["an object without url", { documentTitle: "Title" }],
    ["an object with a non-string url", { url: 42, documentTitle: "Title" }],
    ["an object with an empty url", { url: "  ", documentTitle: "Title" }],
    ["an object without documentTitle", { url: URL_A }],
  ])("rejects %s", (_label, value) => {
    expect(parsePageSnapshot(value)).toBeNull();
  });

  it("fills missing optional parts with empty values", () => {
    expect(parsePageSnapshot({ url: URL_A, documentTitle: "Title" })).toEqual({
      url: URL_A,
      loadedUrl: null,
      documentTitle: "Title",
      meta: {},
      canonicalUrl: null,
      jsonLd: [],
      microdata: [],
      youtube: {
        liveTitle: null,
        channelName: null,
        playlistThumbnailUrl: null,
        hasPodcastMarker: false,
      },
    });
  });

  it("drops malformed meta values and lower-cases keys", () => {
    const parsed = parsePageSnapshot({
      url: URL_A,
      documentTitle: "Title",
      meta: { "OG:Title": "Kept", description: 7, empty: "   ", nested: { a: 1 } },
    });

    expect(parsed?.meta).toEqual({ "og:title": "Kept" });
  });

  it("cannot be used to change an object prototype through meta keys", () => {
    const meta = JSON.parse('{"__proto__": "polluted", "og:title": "T"}') as unknown;
    const parsed = parsePageSnapshot({ url: URL_A, documentTitle: "T", meta });

    expect(Object.getPrototypeOf(parsed?.meta)).toBe(Object.prototype);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("drops malformed and untyped structured-data nodes", () => {
    const parsed = parsePageSnapshot({
      url: URL_A,
      documentTitle: "Title",
      jsonLd: [
        null,
        "node",
        { headline: "No types" },
        { types: "Article", headline: "Types not an array" },
        { types: [1, null], headline: "No string types" },
        { types: ["Article"], headline: 5, url: "/relative" },
      ],
      microdata: { types: ["Article"] },
    });

    expect(parsed?.jsonLd).toEqual([
      {
        types: ["Article"],
        headline: null,
        name: null,
        description: null,
        image: null,
        url: "/relative",
        publisher: null,
      },
    ]);
    expect(parsed?.microdata).toEqual([]);
  });

  it("caps node counts and string lengths", () => {
    const parsed = parsePageSnapshot({
      url: URL_A,
      documentTitle: "T".repeat(10_000),
      jsonLd: Array.from({ length: 80 }, () => ({
        types: ["Article"],
        description: "d".repeat(10_000),
      })),
    });

    expect(parsed?.documentTitle).toHaveLength(5_000);
    expect(parsed?.jsonLd).toHaveLength(50);
    expect(parsed?.jsonLd[0]?.description).toHaveLength(5_000);
  });

  it("only accepts a literal true podcast marker", () => {
    const parsed = parsePageSnapshot({
      url: URL_A,
      documentTitle: "T",
      youtube: { hasPodcastMarker: "true", liveTitle: 3 },
    });

    expect(parsed?.youtube).toMatchObject({
      hasPodcastMarker: false,
      liveTitle: null,
    });
  });
});

describe("isSameDocument", () => {
  it.each([
    [URL_A, URL_A, true],
    [URL_A, `${URL_A}#section`, true],
    [`${URL_A}?a=1`, `${URL_A}?a=1#x`, true],
    [URL_A, `${URL_A}?a=1`, false],
    [URL_A, "https://blog.example.com/other", false],
    ["https://www.youtube.com/watch?v=aaaaaaaaaaa", "https://www.youtube.com/watch?v=bbbbbbbbbbb", false],
    ["not a url", URL_A, false],
  ])("%s vs %s -> %s", (left, right, expected) => {
    expect(isSameDocument(left, right)).toBe(expected);
  });
});
