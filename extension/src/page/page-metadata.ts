import type { YouTubeOEmbedMetadata } from "@sbc/shared";
import { selectExtractor } from "../extractors/registry";
import { createFallbackSnapshot } from "../extractors/snapshot";
import type { PageSnapshot } from "../extractors/types";
import {
  isSameDocument,
  parsePageSnapshot,
} from "../extractors/validate-snapshot";
import type { PageMetadataResponse, SnapshotSource } from "../messages";
import { toErrorMessage } from "../utils/errors";
import { buildActivePageResponse } from "./active-page";

/** The tab fields extraction needs, kept local so this module stays testable. */
export interface MetadataTab {
  id?: number;
  url?: string;
  title?: string;
}

export interface PageMetadataDeps {
  /**
   * Collects the live page snapshot from the tab's top frame. May throw or
   * resolve with anything; the result is validated here.
   */
  collectSnapshot(tabId: number): Promise<unknown>;
  /** Backend oEmbed lookup. Should resolve to null on failure. */
  fetchYouTubeOEmbed(videoUrl: string): Promise<YouTubeOEmbedMetadata | null>;
}

async function collectUsableSnapshot(
  tab: MetadataTab,
  pageUrl: string,
  deps: PageMetadataDeps,
): Promise<PageSnapshot | null> {
  if (typeof tab.id !== "number") {
    return null;
  }

  let raw: unknown;
  try {
    raw = await deps.collectSnapshot(tab.id);
  } catch {
    // Restricted pages (browser pages, extension stores), pages without an
    // activeTab grant, and tabs that closed mid-request all land here.
    return null;
  }

  const snapshot = parsePageSnapshot(raw);

  // The active tab's URL is the source of truth. A snapshot from another
  // document (the tab navigated while we were collecting) is discarded.
  if (!snapshot || !isSameDocument(snapshot.url, pageUrl)) {
    return null;
  }

  return snapshot;
}

/**
 * Builds the GET_PAGE_METADATA response for the active tab:
 * classify → collect snapshot → validate → fall back to tab data → extract.
 *
 * Never throws. All extraction logic stays in the extractor registry.
 */
export async function buildPageMetadataResponse(
  tab: MetadataTab | null | undefined,
  deps: PageMetadataDeps,
): Promise<PageMetadataResponse> {
  const active = buildActivePageResponse(tab);

  if (!active.ok) {
    return { ok: false, error: active.error };
  }

  const { page } = active;
  if (!page.supported) {
    return {
      ok: false,
      error: {
        code: "UNSUPPORTED_PAGE",
        message: page.unsupportedReason ?? "This page cannot be saved.",
      },
    };
  }

  // buildActivePageResponse only succeeds with a tab that has a URL.
  const pageTab = tab as MetadataTab;
  const pageUrl = page.url;
  const tabTitle = typeof pageTab.title === "string" ? pageTab.title : "";

  const collected = await collectUsableSnapshot(pageTab, pageUrl, deps);
  const snapshotSource: SnapshotSource = collected ? "page" : "tab";
  const snapshot = collected ?? createFallbackSnapshot(pageUrl, tabTitle);

  const extractor = selectExtractor(new URL(pageUrl));

  try {
    const metadata = await extractor.extract({
      snapshot,
      activeUrl: pageUrl,
      tabTitle,
      // oEmbed is an optional improvement; a failure must never break
      // extraction, so errors become "no result".
      fetchYouTubeOEmbed: async (videoUrl) => {
        try {
          return await deps.fetchYouTubeOEmbed(videoUrl);
        } catch {
          return null;
        }
      },
    });

    return { ok: true, metadata, extractor: extractor.name, snapshotSource };
  } catch (error) {
    return {
      ok: false,
      error: {
        code: "EXTRACTION_FAILED",
        message: `Could not extract page details: ${toErrorMessage(error)}`,
      },
    };
  }
}
