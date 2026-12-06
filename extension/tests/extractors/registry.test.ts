import { describe, expect, it } from "vitest";
import { genericExtractor } from "../../src/extractors/generic";
import { mediumExtractor } from "../../src/extractors/medium";
import { EXTRACTORS, selectExtractor } from "../../src/extractors/registry";
import { substackExtractor } from "../../src/extractors/substack";
import { youtubeExtractor } from "../../src/extractors/youtube";

const select = (url: string) => selectExtractor(new URL(url)).name;

describe("EXTRACTORS", () => {
  it("contains the four extractors with generic last", () => {
    expect(EXTRACTORS.map((extractor) => extractor.name)).toEqual([
      "youtube",
      "medium",
      "substack",
      "generic",
    ]);
    expect(EXTRACTORS.at(-1)).toBe(genericExtractor);
  });

  it("gives generic a catch-all match", () => {
    expect(genericExtractor.matches(new URL("https://anything.example/"))).toBe(true);
  });

  it("keeps specialised extractors disjoint", () => {
    const samples = [
      "https://www.youtube.com/watch?v=aBcDeFgHiJ1",
      "https://medium.com/@jane/post",
      "https://notes.substack.com/p/post",
    ];
    const specialised = [youtubeExtractor, mediumExtractor, substackExtractor];

    for (const sample of samples) {
      const matches = specialised.filter((extractor) =>
        extractor.matches(new URL(sample)),
      );
      expect(matches).toHaveLength(1);
    }
  });
});

describe("selectExtractor", () => {
  it.each([
    "https://www.youtube.com/watch?v=aBcDeFgHiJ1",
    "https://youtube.com/shorts/aBcDeFgHiJ1",
    "https://m.youtube.com/watch?v=aBcDeFgHiJ1",
    "https://music.youtube.com/playlist?list=PLx",
    "https://youtu.be/aBcDeFgHiJ1",
    "https://WWW.YOUTUBE.COM/watch?v=aBcDeFgHiJ1",
  ])("selects youtube for %s", (url) => {
    expect(select(url)).toBe("youtube");
  });

  it("selects youtube for a fully-qualified hostname with a trailing dot", () => {
    expect(select("https://www.youtube.com./watch?v=aBcDeFgHiJ1")).toBe("youtube");
    expect(select("https://youtu.be./aBcDeFgHiJ1")).toBe("youtube");
  });

  it("selects medium and substack for hostnames with a trailing dot", () => {
    expect(select("https://medium.com./@jane/post")).toBe("medium");
    expect(select("https://notes.substack.com./p/post")).toBe("substack");
  });

  it("does not let a trailing dot turn a lookalike into a match", () => {
    expect(select("https://notyoutube.com./watch?v=aBcDeFgHiJ1")).toBe("generic");
    expect(select("https://youtube.com.evil.test./watch")).toBe("generic");
  });

  it.each([
    "https://medium.com/@jane/understanding-event-loops-3f2a1b",
    "https://jane.medium.com/understanding-event-loops-3f2a1b",
    "https://engineering.medium.com/post",
  ])("selects medium for %s", (url) => {
    expect(select(url)).toBe("medium");
  });

  it.each([
    "https://notesfromthefield.substack.com/p/why-we-write",
    "https://substack.com/home",
    "https://substack.com/@writer",
  ])("selects substack for %s", (url) => {
    expect(select(url)).toBe("substack");
  });

  it.each([
    "https://blog.example.com/posts/how-x-works",
    "http://localhost:3000/test",
    "https://overreacted.io/a-post/",
    "https://engineering.example.org/2026/12/notes",
  ])("falls back to generic for %s", (url) => {
    expect(select(url)).toBe("generic");
  });

  it.each([
    "https://notyoutube.com/watch?v=aBcDeFgHiJ1",
    "https://youtube.com.evil.test/watch?v=aBcDeFgHiJ1",
    "https://youtube.co/watch?v=aBcDeFgHiJ1",
    "https://my-youtube.com/watch?v=aBcDeFgHiJ1",
    "https://notmedium.com/post",
    "https://medium.com.evil.test/post",
    "https://medium.co/post",
    "https://evilsubstack.com/p/post",
    "https://substack.com.evil.test/p/post",
    "https://substack.co/p/post",
  ])("does not let lookalike domain %s reach a specialised extractor", (url) => {
    expect(select(url)).toBe("generic");
  });

  it("treats custom-domain publications as generic", () => {
    // Only medium.com and *.substack.com are in scope; custom domains are generic.
    expect(select("https://www.platformer.news/p/post")).toBe("generic");
    expect(select("https://towardsdatascience.com/post")).toBe("generic");
  });
});
