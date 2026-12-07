import type { YouTubeOEmbedMetadata } from "@sbc/shared";

/**
 * The type the extension suggests for a saved item. `null` means the page
 * could not be classified reliably; the user should choose the type.
 */
export const SUGGESTED_TYPES = ["Video", "Course", "Blog", "Podcast"] as const;

export type SuggestedType = (typeof SUGGESTED_TYPES)[number];

/**
 * One schema.org entity found on the page, from either a JSON-LD node or a
 * microdata `itemscope`. Nodes are kept separate so extractors can choose the
 * node that describes the content (an Article, say) rather than the site's
 * WebSite, Organization or author Person node.
 */
export interface StructuredNode {
  /** Raw schema.org type names or IRIs, e.g. "BlogPosting" or "https://schema.org/Person". */
  types: string[];
  headline: string | null;
  name: string | null;
  description: string | null;
  image: string | null;
  url: string | null;
  publisher: string | null;
}

export interface YouTubeSnapshot {
  liveTitle: string | null;
  channelName: string | null;
  playlistThumbnailUrl: string | null;
  hasPodcastMarker: boolean;
}

/**
 * A serialisable view of the live page. The collector that produces this runs
 * inside the tab and must not reference module-scope values, because browsers
 * serialise the function before injecting it.
 */
export interface PageSnapshot {
  url: string;
  /**
   * The URL the document was loaded at (the navigation timing entry), or null
   * when unknown. It differs from `url` after in-page navigation (pushState),
   * when the <head> metadata may still describe the page first loaded.
   */
  loadedUrl: string | null;
  documentTitle: string;
  meta: Record<string, string>;
  canonicalUrl: string | null;
  /** JSON-LD nodes in document order, including flattened `@graph` entries. */
  jsonLd: StructuredNode[];
  /** Microdata items (`[itemscope][itemtype]`) in document order. */
  microdata: StructuredNode[];
  youtube: YouTubeSnapshot;
}

export interface ExtractionContext {
  snapshot: PageSnapshot;
  activeUrl: string;
  tabTitle: string;
  fetchYouTubeOEmbed: (
    videoUrl: string,
  ) => Promise<YouTubeOEmbedMetadata | null>;
}

export interface PageMetadata {
  title: string;
  url: string;
  type: SuggestedType | null;
  description: string | null;
  thumbnailUrl: string | null;
  publication: string | null;
  warning: string | null;
}

export interface Extractor {
  readonly name: string;
  matches(url: URL): boolean;
  extract(context: ExtractionContext): Promise<PageMetadata>;
}
