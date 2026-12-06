import { describe, expect, it } from "vitest";
import { TITLE_MAX_LENGTH } from "../../src/extractors/helpers";
import { SUGGESTED_TYPES, type PageMetadata } from "../../src/extractors/types";
import { reviewValuesFromMetadata, validateReview } from "../../src/popup/review-form";

const valid = {
  title: "How X Works",
  url: "https://blog.example.com/posts/how-x-works",
  type: "Blog",
};

const metadata: PageMetadata = {
  title: "How X Works",
  url: "https://blog.example.com/posts/how-x-works",
  type: "Blog",
  description: "A deep dive.",
  thumbnailUrl: null,
  publication: "Example Blog",
  warning: null,
};

describe("reviewValuesFromMetadata", () => {
  it("pre-fills the editable fields from extracted metadata", () => {
    expect(reviewValuesFromMetadata(metadata)).toEqual({
      title: "How X Works",
      url: "https://blog.example.com/posts/how-x-works",
      type: "Blog",
    });
  });

  it("keeps an undetected type as null", () => {
    expect(reviewValuesFromMetadata({ ...metadata, type: null }).type).toBeNull();
  });

  it("produces values that pass validation unchanged", () => {
    const values = reviewValuesFromMetadata(metadata);
    const result = validateReview({ ...values, type: values.type ?? "" });

    expect(result.errors).toEqual({});
    expect(result.values).toEqual(values);
  });
});

describe("validateReview", () => {
  it("accepts valid edits", () => {
    expect(validateReview(valid)).toEqual({
      values: { title: "How X Works", url: valid.url, type: "Blog" },
      errors: {},
    });
  });

  it("trims and collapses whitespace in the title and trims the URL", () => {
    const { values, errors } = validateReview({
      title: "  How   X\n Works  ",
      url: `  ${valid.url}  `,
      type: "Blog",
    });

    expect(errors).toEqual({});
    expect(values.title).toBe("How X Works");
    expect(values.url).toBe(valid.url);
  });

  it.each(["", "   ", "\n\t"])("requires a title (%j)", (title) => {
    expect(validateReview({ ...valid, title }).errors.title).toBe("Enter a title.");
  });

  it("limits the title to the extractor's maximum length", () => {
    expect(validateReview({ ...valid, title: "a".repeat(TITLE_MAX_LENGTH) }).errors).toEqual({});
    expect(validateReview({ ...valid, title: "a".repeat(TITLE_MAX_LENGTH + 1) }).errors.title).toMatch(
      /under 300 characters/,
    );
  });

  it("requires a URL", () => {
    expect(validateReview({ ...valid, url: " " }).errors.url).toBe("Enter the page URL.");
  });

  it.each([
    "blog.example.com/posts/x",
    "not a url",
    "javascript:alert(1)",
    "file:///etc/passwd",
    "chrome://settings",
    "ftp://example.com/file",
  ])("rejects %s as a URL", (url) => {
    expect(validateReview({ ...valid, url }).errors.url).toBe(
      "Enter a complete http:// or https:// URL.",
    );
  });

  it("accepts http and https URLs, keeping the user's edit as typed", () => {
    expect(validateReview({ ...valid, url: "http://example.com" }).values.url).toBe("http://example.com");
    expect(validateReview({ ...valid, url: "https://www.youtube.com/watch?v=abc&list=PL1" }).errors).toEqual({});
  });

  it.each(SUGGESTED_TYPES)("accepts the %s type", (type) => {
    expect(validateReview({ ...valid, type }).values.type).toBe(type);
  });

  it("treats an empty type as not set", () => {
    expect(validateReview({ ...valid, type: "" })).toMatchObject({
      values: { type: null },
      errors: {},
    });
  });

  it.each(["Shorts", "blog", "Article", "__proto__"])("rejects the unknown type %j", (type) => {
    const result = validateReview({ ...valid, type });

    expect(result.errors.type).toBe("Choose one of the listed types.");
    expect(result.values.type).toBeNull();
  });

  it("reports every invalid field at once", () => {
    expect(Object.keys(validateReview({ title: "", url: "x", type: "Nope" }).errors).sort()).toEqual([
      "title",
      "type",
      "url",
    ]);
  });
});
