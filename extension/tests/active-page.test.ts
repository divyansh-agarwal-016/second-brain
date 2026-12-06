import { describe, expect, it } from "vitest";
import { buildActivePageResponse } from "../src/page/active-page";

describe("buildActivePageResponse", () => {
  it("reports a missing active tab", () => {
    expect(buildActivePageResponse(null)).toEqual({
      ok: false,
      error: {
        code: "NO_ACTIVE_TAB",
        message: "No active tab was found. Open a web page and try again.",
      },
    });
  });

  it("reports a tab whose URL the browser did not expose", () => {
    expect(buildActivePageResponse({ title: "New tab" })).toMatchObject({
      ok: false,
      error: { code: "TAB_URL_UNAVAILABLE" },
    });
    expect(buildActivePageResponse({ url: "   ", title: "New tab" })).toMatchObject(
      {
        ok: false,
        error: { code: "TAB_URL_UNAVAILABLE" },
      },
    );
  });

  it("builds page info for a supported page", () => {
    expect(
      buildActivePageResponse({
        url: "https://www.youtube.com/watch?v=abc",
        title: "A video",
      }),
    ).toEqual({
      ok: true,
      page: {
        url: "https://www.youtube.com/watch?v=abc",
        title: "A video",
        hostname: "www.youtube.com",
        site: "youtube",
        supported: true,
        unsupportedReason: null,
      },
    });
  });

  it("returns unsupported page info for browser pages", () => {
    const response = buildActivePageResponse({
      url: "chrome://extensions",
      title: "Extensions",
    });

    expect(response.ok).toBe(true);
    if (!response.ok) {
      throw new Error("expected a page response");
    }

    expect(response.page).toMatchObject({
      url: "chrome://extensions",
      title: "Extensions",
      supported: false,
      site: null,
    });
    expect(response.page.unsupportedReason).toContain("browser page");
  });

  it("does not crash when title is missing", () => {
    expect(
      buildActivePageResponse({ url: "https://example.com/post" }),
    ).toMatchObject({
      ok: true,
      page: { title: "Untitled page", site: "generic" },
    });
  });
});
