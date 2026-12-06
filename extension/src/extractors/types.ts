import type { YouTubeOEmbedMetadata } from "@sbc/shared";

/**
 * The type the extension suggests for a saved item. `null` means the page
 * could not be classified reliably; the user should choose the type.
 */
export type SuggestedType = "Video" | "Course" | "Blog" | "Podcast";

export interface JsonLdSummary {
  types: string[];
  headline: string | null;
  name: string | null;
  description: string | null;
  image: string | null;
  url: string | null;
  publisher: string | null;
}

export interface MicrodataSummary {
  headline: string | null;
  description: string | null;
  image: string | null;
  url: string | null;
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
  documentTitle: string;
  meta: Record<string, string>;
  canonicalUrl: string | null;
  jsonLd: JsonLdSummary;
  microdata: MicrodataSummary;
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
