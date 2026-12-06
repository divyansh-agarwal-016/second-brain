import { vi } from "vitest";
import type { YouTubeOEmbedMetadata } from "@sbc/shared";
import { createFallbackSnapshot } from "../../src/extractors/snapshot";
import type {
  ExtractionContext,
  JsonLdSummary,
  MicrodataSummary,
  PageSnapshot,
  YouTubeSnapshot,
} from "../../src/extractors/types";

/**
 * Fixture builders for extractor tests.
 *
 * A fixture models what `collectPageSnapshot()` would return for a real page.
 * Nothing here touches the network or a browser.
 */

export interface SnapshotOverrides {
  url?: string;
  documentTitle?: string;
  meta?: Record<string, string>;
  canonicalUrl?: string | null;
  jsonLd?: Partial<JsonLdSummary>;
  microdata?: Partial<MicrodataSummary>;
  youtube?: Partial<YouTubeSnapshot>;
}

export function makeSnapshot(
  url: string,
  overrides: SnapshotOverrides = {},
): PageSnapshot {
  const base = createFallbackSnapshot(url, overrides.documentTitle ?? "");

  return {
    url: overrides.url ?? url,
    documentTitle: base.documentTitle,
    meta: { ...overrides.meta },
    canonicalUrl: overrides.canonicalUrl ?? null,
    jsonLd: { ...base.jsonLd, ...overrides.jsonLd },
    microdata: { ...base.microdata, ...overrides.microdata },
    youtube: { ...base.youtube, ...overrides.youtube },
  };
}

export type OEmbedMock = ReturnType<
  typeof vi.fn<(videoUrl: string) => Promise<YouTubeOEmbedMetadata | null>>
>;

export interface ContextOptions {
  /** Defaults to `snapshot.url`. */
  activeUrl?: string;
  /** Defaults to `snapshot.documentTitle`, as the tab title usually is. */
  tabTitle?: string;
  /** What the mocked backend oEmbed fallback resolves to. Defaults to null. */
  oEmbed?: YouTubeOEmbedMetadata | null;
}

export function makeContext(
  snapshot: PageSnapshot,
  options: ContextOptions = {},
): { context: ExtractionContext; fetchYouTubeOEmbed: OEmbedMock } {
  const oEmbed = options.oEmbed ?? null;
  const fetchYouTubeOEmbed = vi.fn(
    async (_videoUrl: string): Promise<YouTubeOEmbedMetadata | null> => oEmbed,
  );

  return {
    context: {
      snapshot,
      activeUrl: options.activeUrl ?? snapshot.url,
      tabTitle: options.tabTitle ?? snapshot.documentTitle,
      fetchYouTubeOEmbed,
    },
    fetchYouTubeOEmbed,
  };
}

/**
 * Makes any accidental network call fail loudly. Extractors must only reach
 * the network through the injected `fetchYouTubeOEmbed`.
 */
export function disableNetwork(): void {
  vi.stubGlobal(
    "fetch",
    vi.fn(() => {
      throw new Error("Network access is disabled in extractor tests.");
    }),
  );
}
