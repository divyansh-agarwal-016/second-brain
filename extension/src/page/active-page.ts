import type { ActivePageResponse } from "../messages";
import { describePage } from "./page-info";

/**
 * The tab fields this module needs. Keeping the shape local means the message
 * builder stays browser-type free and is easy to test.
 */
export interface TabSnapshot {
  url?: string;
  title?: string;
}

export function buildActivePageResponse(
  tab: TabSnapshot | null | undefined,
): ActivePageResponse {
  if (!tab) {
    return {
      ok: false,
      error: {
        code: "NO_ACTIVE_TAB",
        message: "No active tab was found. Open a web page and try again.",
      },
    };
  }

  const url = typeof tab.url === "string" ? tab.url : "";

  if (!url.trim()) {
    return {
      ok: false,
      error: {
        code: "TAB_URL_UNAVAILABLE",
        message:
          "The browser did not expose the active tab's URL. Open a normal web page and try again.",
      },
    };
  }

  const title = typeof tab.title === "string" ? tab.title : "";
  return { ok: true, page: describePage(url, title) };
}
