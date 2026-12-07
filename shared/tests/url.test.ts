import { describe, expect, it } from "vitest";
import { normalizePageUrl, youtubeIds } from "../src/url";
import * as shared from "../src/index";
import { normalizePageUrl as extensionNormalize } from "../../extension/src/extractors/url";

describe("shared URL normalisation", () => {
  it("is the very function the extension uses and the backend imports", () => {
    expect(extensionNormalize).toBe(normalizePageUrl);
    expect(shared.normalizePageUrl).toBe(normalizePageUrl);
  });

  it("keeps the established behaviour", () => {
    expect(
      normalizePageUrl("https://www.youtube.com/watch?v=aBcDeFgHiJ1&list=PL1&si=x&utm_source=y&fbclid=z&gclid=w"),
    ).toBe("https://www.youtube.com/watch?v=aBcDeFgHiJ1&list=PL1");
  });
});

describe("B2: removing tracking parameters keeps the rest of the query as written", () => {
  it.each([
    ["%20 stays %20", "https://ex.com/s?q=a%20b&utm_source=x", "https://ex.com/s?q=a%20b"],
    ["+ stays +", "https://ex.com/s?q=a+b&utm_source=x", "https://ex.com/s?q=a+b"],
    ["a valueless parameter stays valueless", "https://ex.com/p?print&utm_source=x", "https://ex.com/p?print"],
    ["an empty value stays empty", "https://ex.com/p?print=&utm_source=x", "https://ex.com/p?print="],
    ["tracking mixed in, order kept", "https://ex.com/a?utm_source=x&b=2&fbclid=y&a=1&gclid=z", "https://ex.com/a?b=2&a=1"],
    ["encoded tracking names are recognised", "https://ex.com/a?utm%5Fsource=x&id=1&SI=2", "https://ex.com/a?id=1"],
    ["only tracking: the ? goes", "https://ex.com/a?utm_source=x&si=1", "https://ex.com/a"],
    ["empty segments go", "https://ex.com/a?&id=1&&utm_source=x&", "https://ex.com/a?id=1"],
    ["the fragment stays", "https://ex.com/a?id=1&utm_source=x#part", "https://ex.com/a?id=1#part"],
  ])("%s", (_label, input, expected) => {
    expect(normalizePageUrl(input)).toBe(expected);
  });

  it("normalises a URL the same with and without tracking parameters", () => {
    for (const query of ["q=a%20b", "q=a+b", "print", "print=", "next=%2Fa%3Fb%3D1", "x=%E2%9C%93&y=", "a=1;b=2"]) {
      const plain = `https://ex.com/p?${query}`;
      expect(normalizePageUrl(`${plain}&utm_campaign=c`)).toBe(normalizePageUrl(plain));
      expect(normalizePageUrl(`https://ex.com/p?fbclid=f&${query}`)).toBe(normalizePageUrl(plain));
    }
  });

  it("does not make genuinely different pages equal", () => {
    const distinct = [
      "https://ex.com/a?id=7",
      "https://ex.com/a?id=8",
      "https://ex.com/a?id=7&page=2",
      "https://ex.com/a?page=2&id=7",
      "https://ex.com/a?q=ab",
      "https://ex.com/a?utmost=1",
      "https://ex.com/a?sid=1",
      "https://ex.com/a#other",
      "https://ex.com/b?id=7",
    ];
    expect(new Set(distinct.map(normalizePageUrl)).size).toBe(distinct.length);
  });

  it("is idempotent", () => {
    for (const url of ["https://ex.com/s?q=a%20b&utm_source=x", "https://ex.com/p?print&x=", "https://youtu.be/aBcDeFgHiJ1?t=4"]) {
      expect(normalizePageUrl(normalizePageUrl(url))).toBe(normalizePageUrl(url));
    }
  });
});

describe("B1: one canonical form for each YouTube video and playlist", () => {
  const ID = "aBcDeFgHiJ1";
  const watch = `https://www.youtube.com/watch?v=${ID}`;

  it.each([
    `https://youtu.be/${ID}`,
    `https://youtu.be/${ID}?si=share&t=12`,
    `${watch}&themeRefresh=1`,
    `${watch}&pp=ygUFaGVsbG8%3D`,
    `${watch}&t=30s`,
    `${watch}&feature=shared&ab_channel=X`,
    `${watch}&list=RD${ID}&start_radio=1`,
    `${watch}&list=WL&index=4`,
    `https://m.youtube.com/watch?v=${ID}`,
    `http://youtube.com/watch?v=${ID}#comments`,
    `https://www.youtube.com/embed/${ID}?start=5`,
    `https://www.youtube.com/live/${ID}?feature=share`,
    `https://www.youtube.com/watch/?v=${ID}`,
  ])("%s", (input) => {
    expect(normalizePageUrl(input)).toBe(watch);
  });

  it("keeps a real playlist with the video and drops index and pp", () => {
    expect(normalizePageUrl(`https://youtu.be/${ID}?list=PLcourse_1&si=x`)).toBe(`${watch}&list=PLcourse_1`);
    expect(normalizePageUrl(`${watch}&index=3&list=PLcourse_1&pp=x`)).toBe(`${watch}&list=PLcourse_1`);
  });

  it("canonicalises playlist pages and leaves other YouTube pages alone", () => {
    expect(normalizePageUrl("https://m.youtube.com/playlist?list=PLcourse&jct=1&si=2")).toBe(
      "https://www.youtube.com/playlist?list=PLcourse",
    );
    for (const url of [
      "https://www.youtube.com/@channel/videos",
      "https://www.youtube.com/results?search_query=a+b",
      "https://www.youtube.com/watch?v=tooShort",
      "https://www.youtube.com/playlist",
      "https://music.youtube.com/watch?v=aBcDeFgHiJ1&si=x",
    ]) {
      expect(normalizePageUrl(url)).toBe(normalizePageUrl(url.replace(/[?&]si=x$/, "")));
      expect(youtubeIds(normalizePageUrl(url))).toBeNull();
    }
  });

  it("reports the ids of canonical links only", () => {
    expect(youtubeIds(`${watch}&list=PLcourse`)).toEqual({ videoId: ID, playlistId: "PLcourse" });
    expect(youtubeIds("https://www.youtube.com/playlist?list=PLcourse")).toEqual({ videoId: null, playlistId: "PLcourse" });
    expect(youtubeIds(`https://youtu.be/${ID}`)).toBeNull();
    expect(youtubeIds("https://example.com/watch?v=aBcDeFgHiJ1")).toBeNull();
  });
});

describe("allowDuplicate contract", () => {
  const page = {
    title: "T",
    url: "https://example.com/a",
    type: "Blog",
    status: "Later",
    category: "Tech",
    nextAction: "Read & Summarize",
  };

  it("defaults to false and accepts only a boolean", () => {
    expect(shared.createPageRequestSchema.parse(page).allowDuplicate).toBe(false);
    expect(shared.createPageRequestSchema.parse({ ...page, allowDuplicate: true }).allowDuplicate).toBe(true);
    for (const value of ["true", 1, null]) {
      expect(shared.createPageRequestSchema.safeParse({ ...page, allowDuplicate: value }).success).toBe(false);
    }
  });
});
