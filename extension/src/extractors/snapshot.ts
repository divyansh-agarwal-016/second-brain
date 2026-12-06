import type {
  JsonLdSummary,
  MicrodataSummary,
  PageSnapshot,
  YouTubeSnapshot,
} from "./types";

export function emptyJsonLd(): JsonLdSummary {
  return {
    types: [],
    headline: null,
    name: null,
    description: null,
    image: null,
    url: null,
    publisher: null,
  };
}

export function emptyMicrodata(): MicrodataSummary {
  return {
    headline: null,
    description: null,
    image: null,
    url: null,
  };
}

export function emptyYouTube(): YouTubeSnapshot {
  return {
    liveTitle: null,
    channelName: null,
    playlistThumbnailUrl: null,
    hasPodcastMarker: false,
  };
}

/**
 * Used when script injection is unavailable, so extraction can still return a
 * useful best-effort result from the tab's own URL and title.
 */
export function createFallbackSnapshot(
  url: string,
  title: string,
): PageSnapshot {
  return {
    url,
    documentTitle: title,
    meta: {},
    canonicalUrl: null,
    jsonLd: emptyJsonLd(),
    microdata: emptyMicrodata(),
    youtube: emptyYouTube(),
  };
}
