import { describe, expect, it } from "vitest";
import {
  classifyPageUrl,
  describePage,
  detectSite,
} from "../src/page/page-info";

describe("classifyPageUrl", () => {
  it.each([
    ["https://www.youtube.com/watch?v=abc123", "www.youtube.com"],
    ["https://youtube.com/shorts/abc", "youtube.com"],
    ["https://m.youtube.com/watch?v=abc", "m.youtube.com"],
    ["https://music.youtube.com/playlist?list=abc", "music.youtube.com"],
    ["https://youtu.be/abc123", "youtu.be"],
  ])("detects YouTube for %s", (url, hostname) => {
    expect(classifyPageUrl(url)).toMatchObject({
      supported: true,
      site: "youtube",
      hostname,
      unsupportedReason: null,
    });
  });

  it.each([
    ["https://medium.com/@writer/post", "medium.com"],
    ["https://blog.medium.com/post", "blog.medium.com"],
  ])("detects Medium for %s", (url, hostname) => {
    expect(classifyPageUrl(url)).toMatchObject({
      supported: true,
      site: "medium",
      hostname,
    });
  });

  it.each([
    ["https://example.substack.com/p/post", "example.substack.com"],
    ["https://substack.com/home", "substack.com"],
  ])("detects Substack for %s", (url, hostname) => {
    expect(classifyPageUrl(url)).toMatchObject({
      supported: true,
      site: "substack",
      hostname,
    });
  });

  it.each([
    "https://example.com/post",
    "http://localhost:3000/test",
    "https://towardsdatascience.com/a-post",
  ])("treats %s as a supported generic page", (url) => {
    expect(classifyPageUrl(url)).toMatchObject({
      supported: true,
      site: "generic",
      unsupportedReason: null,
    });
  });

  it("normalises hostname case and a trailing dot", () => {
    expect(classifyPageUrl("https://WWW.YouTube.COM./watch?v=abc")).toMatchObject(
      {
        supported: true,
        site: "youtube",
        hostname: "www.youtube.com",
      },
    );
  });

  it.each([
    ["chrome://extensions", "browser page"],
    ["about:blank", "browser page"],
    ["moz-extension://abc/popup.html", "Extension pages"],
    ["chrome-extension://abc/popup.html", "Extension pages"],
    ["file:///home/user/page.html", "Local files"],
    ["data:text/html,<h1>hi</h1>", "no normal web address"],
    ["ftp://example.com/file", "ftp scheme"],
    ["not a url", "could not be read"],
  ])("rejects %s with a plain-language reason", (url, reasonPart) => {
    const result = classifyPageUrl(url);
    expect(result.supported).toBe(false);
    expect(result.site).toBeNull();
    expect(result.unsupportedReason).toContain(reasonPart);
  });

  it("explains an empty URL", () => {
    expect(classifyPageUrl("   ")).toMatchObject({
      url: "",
      supported: false,
      site: null,
      hostname: null,
      unsupportedReason: "The active tab does not expose a URL.",
    });
  });
});

describe("describePage", () => {
  it("trims the title and keeps the URL classification", () => {
    expect(
      describePage("https://example.substack.com/p/post", "  A useful post  "),
    ).toMatchObject({
      title: "A useful post",
      site: "substack",
      supported: true,
    });
  });

  it("falls back to a readable title", () => {
    expect(describePage("https://example.com/post", "   ").title).toBe(
      "Untitled page",
    );
  });

  it("keeps the URL when the page is unsupported", () => {
    expect(describePage("chrome://extensions", "Extensions")).toMatchObject({
      url: "chrome://extensions",
      title: "Extensions",
      supported: false,
      site: null,
    });
  });
});

describe("detectSite", () => {
  it("returns generic without a hostname", () => {
    expect(detectSite(null)).toBe("generic");
  });

  it("does not treat lookalike domains as YouTube", () => {
    expect(detectSite("notyoutube.com")).toBe("generic");
    expect(detectSite("youtube.com.evil.test")).toBe("generic");
  });
});
