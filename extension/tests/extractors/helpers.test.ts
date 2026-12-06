import { describe, expect, it } from "vitest";
import {
  schemaTypeName,
  selectContentNode,
  siteOf,
} from "../../src/extractors/helpers";
import { node } from "../fixtures/snapshots";

describe("schemaTypeName", () => {
  it.each([
    ["BlogPosting", "blogposting"],
    ["https://schema.org/BlogPosting", "blogposting"],
    ["http://schema.org/NewsArticle", "newsarticle"],
    ["schema:Article", "article"],
    ["  WebSite  ", "website"],
  ])("%s -> %s", (input, expected) => {
    expect(schemaTypeName(input)).toBe(expected);
  });
});

describe("selectContentNode", () => {
  const website = node({ types: ["WebSite"], name: "Site" });
  const organization = node({ types: ["Organization"], name: "Org" });
  const person = node({ types: ["Person"], name: "Author" });
  const webPage = node({ types: ["WebPage"], name: "Page" });
  const video = node({ types: ["VideoObject"], name: "Video" });
  const article = node({ types: ["BlogPosting"], headline: "Post" });

  it("returns null for no nodes", () => {
    expect(selectContentNode([])).toBeNull();
  });

  it("never selects site-level or author nodes", () => {
    expect(selectContentNode([website, organization, person])).toBeNull();
  });

  it("never selects untyped nodes", () => {
    expect(selectContentNode([node({ name: "Untyped" })])).toBeNull();
  });

  it("prefers an article over everything else, wherever it appears", () => {
    expect(selectContentNode([website, webPage, video, person, article])).toBe(article);
  });

  it("prefers other content types over a WebPage", () => {
    expect(selectContentNode([website, webPage, video])).toBe(video);
  });

  it("falls back to a WebPage", () => {
    expect(selectContentNode([website, organization, webPage])).toBe(webPage);
  });

  it("keeps document order between equally ranked nodes", () => {
    const first = node({ types: ["Article"], headline: "First" });
    const second = node({ types: ["NewsArticle"], headline: "Second" });
    expect(selectContentNode([first, second])).toBe(first);
  });

  it("treats a node with an article type among several types as an article", () => {
    const mixed = node({ types: ["WebPage", "Article"], headline: "Mixed" });
    expect(selectContentNode([webPage, mixed])).toBe(mixed);
  });

  it("excludes organization subtypes", () => {
    expect(
      selectContentNode([
        node({ types: ["NewsMediaOrganization"] }),
        node({ types: ["EducationalOrganization"] }),
        node({ types: ["https://schema.org/Corporation"] }),
      ]),
    ).toBeNull();
  });
});

describe("siteOf", () => {
  it.each([
    ["https://www.youtube.com/watch?v=x", "youtube"],
    ["https://www.youtube.com./watch?v=x", "youtube"],
    ["https://medium.com./@a/b", "medium"],
    ["https://a.substack.com./p/b", "substack"],
    ["https://example.com./", "generic"],
    ["https://notyoutube.com./", "generic"],
  ])("%s -> %s", (url, expected) => {
    expect(siteOf(new URL(url))).toBe(expected);
  });
});
