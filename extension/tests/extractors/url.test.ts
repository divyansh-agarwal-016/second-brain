import { describe, expect, it } from "vitest";
import {
  chooseCanonicalUrl,
  isHttpUrl,
  normalizePageUrl,
  resolveHttpUrl,
} from "../../src/extractors/url";

describe("normalizePageUrl", () => {
  it("removes utm_* parameters, case-insensitively", () => {
    expect(
      normalizePageUrl(
        "https://example.com/post?utm_source=hn&utm_medium=social&UTM_Campaign=x&id=7",
      ),
    ).toBe("https://example.com/post?id=7");
  });

  it("removes si, fbclid and gclid", () => {
    expect(
      normalizePageUrl("https://example.com/a?si=abc&fbclid=f1&gclid=g1&page=2"),
    ).toBe("https://example.com/a?page=2");
  });

  it("drops the query string entirely when only tracking parameters remain", () => {
    expect(normalizePageUrl("https://example.com/a?utm_source=x&si=y")).toBe(
      "https://example.com/a",
    );
  });

  it("preserves meaningful query parameters and their order", () => {
    expect(
      normalizePageUrl("https://example.com/search?q=notion&page=3&sort=new"),
    ).toBe("https://example.com/search?q=notion&page=3&sort=new");
  });

  it("does not remove parameters that only resemble tracking names", () => {
    expect(
      normalizePageUrl("https://example.com/a?sid=1&utm=2&single=3&gclid_x=4"),
    ).toBe("https://example.com/a?sid=1&utm=2&single=3&gclid_x=4");
  });

  it("preserves YouTube v and list while removing share tracking", () => {
    expect(
      normalizePageUrl(
        "https://www.youtube.com/watch?v=aBcDeFgHiJ1&list=PLcourse123&si=share&utm_source=copy",
      ),
    ).toBe("https://www.youtube.com/watch?v=aBcDeFgHiJ1&list=PLcourse123");
  });

  it("keeps a YouTube video's v and list but drops playback parameters such as t and index (B1)", () => {
    expect(
      normalizePageUrl(
        "https://www.youtube.com/watch?v=aBcDeFgHiJ1&list=PLcourse123&index=4&t=90s&si=x",
      ),
    ).toBe("https://www.youtube.com/watch?v=aBcDeFgHiJ1&list=PLcourse123");
  });

  it("turns youtu.be share links into the canonical watch URL, without si (B1)", () => {
    expect(normalizePageUrl("https://youtu.be/aBcDeFgHiJ1?si=share")).toBe(
      "https://www.youtube.com/watch?v=aBcDeFgHiJ1",
    );
  });

  it("leaves URLs without a query string unchanged", () => {
    expect(normalizePageUrl("https://example.com/post")).toBe(
      "https://example.com/post",
    );
    expect(normalizePageUrl("https://example.com")).toBe("https://example.com/");
  });

  it("keeps the fragment", () => {
    expect(
      normalizePageUrl("https://example.com/p?utm_source=x#section-2"),
    ).toBe("https://example.com/p#section-2");
  });

  it("trims surrounding whitespace", () => {
    expect(normalizePageUrl("  https://example.com/p?fbclid=1  ")).toBe(
      "https://example.com/p",
    );
  });

  it("returns invalid URLs unchanged instead of throwing", () => {
    expect(normalizePageUrl("not a url")).toBe("not a url");
  });

  it("returns an empty string for empty input", () => {
    expect(normalizePageUrl("")).toBe("");
    expect(normalizePageUrl("   ")).toBe("");
  });
});

describe("isHttpUrl", () => {
  it.each([
    ["https://example.com", true],
    ["http://localhost:3000/x", true],
    ["ftp://example.com", false],
    ["javascript:alert(1)", false],
    ["not a url", false],
  ])("%s -> %s", (value, expected) => {
    expect(isHttpUrl(value)).toBe(expected);
  });
});

describe("resolveHttpUrl", () => {
  const base = "https://blog.example.com/posts/how-x-works";

  it("resolves relative URLs against the page", () => {
    expect(resolveHttpUrl("/img/cover.png", base)).toBe(
      "https://blog.example.com/img/cover.png",
    );
  });

  it("keeps absolute http(s) URLs", () => {
    expect(resolveHttpUrl("https://cdn.example.net/a.jpg", base)).toBe(
      "https://cdn.example.net/a.jpg",
    );
  });

  it.each([null, undefined, "", "   ", "javascript:alert(1)", "data:image/png;base64,AAAA"])(
    "rejects %j",
    (value) => {
      expect(resolveHttpUrl(value, base)).toBeNull();
    },
  );
});

describe("chooseCanonicalUrl", () => {
  it("uses a same-site canonical URL and normalizes it", () => {
    expect(
      chooseCanonicalUrl(
        "https://blog.example.com/posts/x?utm_source=hn",
        "https://blog.example.com/posts/x?utm_medium=feed",
      ),
    ).toBe("https://blog.example.com/posts/x");
  });

  it("treats www and the bare domain as the same site", () => {
    expect(
      chooseCanonicalUrl("https://www.example.com/a?fbclid=1", "https://example.com/a"),
    ).toBe("https://example.com/a");
  });

  it("resolves a relative canonical URL", () => {
    expect(
      chooseCanonicalUrl("https://blog.example.com/posts/x?ref=home", "/posts/x"),
    ).toBe("https://blog.example.com/posts/x");
  });

  it("ignores a canonical URL on a different site", () => {
    expect(
      chooseCanonicalUrl("https://blog.example.com/posts/x?utm_source=hn", "https://evil.test/x"),
    ).toBe("https://blog.example.com/posts/x");
  });

  it("ignores a non-http canonical URL", () => {
    expect(
      chooseCanonicalUrl("https://blog.example.com/posts/x", "javascript:alert(1)"),
    ).toBe("https://blog.example.com/posts/x");
  });

  it("falls back to the normalized active URL without a canonical URL", () => {
    expect(chooseCanonicalUrl("https://blog.example.com/p?gclid=1", null)).toBe(
      "https://blog.example.com/p",
    );
  });
});
