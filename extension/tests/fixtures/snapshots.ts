import { vi } from "vitest";
import type { YouTubeOEmbedMetadata } from "@sbc/shared";
import { createFallbackSnapshot } from "../../src/extractors/snapshot";
import type {
  ExtractionContext,
  PageSnapshot,
  StructuredNode,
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
  /** Where the document was loaded; differs from the URL after pushState. Defaults to null (unknown). */
  loadedUrl?: string | null;
  documentTitle?: string;
  meta?: Record<string, string>;
  canonicalUrl?: string | null;
  /** JSON-LD nodes in document order. Omitted fields default to null. */
  jsonLd?: Array<Partial<StructuredNode>>;
  /** Microdata items in document order. Omitted fields default to null. */
  microdata?: Array<Partial<StructuredNode>>;
  youtube?: Partial<YouTubeSnapshot>;
}

/** A structured-data node, as the collector emits for one JSON-LD object or itemscope. */
export function node(fields: Partial<StructuredNode>): StructuredNode {
  return {
    types: [],
    headline: null,
    name: null,
    description: null,
    image: null,
    url: null,
    publisher: null,
    ...fields,
  };
}

export function makeSnapshot(
  url: string,
  overrides: SnapshotOverrides = {},
): PageSnapshot {
  const base = createFallbackSnapshot(url, overrides.documentTitle ?? "");

  return {
    url: overrides.url ?? url,
    loadedUrl: overrides.loadedUrl ?? null,
    documentTitle: base.documentTitle,
    meta: { ...overrides.meta },
    canonicalUrl: overrides.canonicalUrl ?? null,
    jsonLd: (overrides.jsonLd ?? []).map(node),
    microdata: (overrides.microdata ?? []).map(node),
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
