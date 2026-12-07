import { describe, expect, it } from "vitest";
import { normalizePageUrl } from "../src/url";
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
