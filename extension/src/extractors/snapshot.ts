import type { PageSnapshot, YouTubeSnapshot } from "./types";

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
    loadedUrl: null,
    documentTitle: title,
    meta: {},
    canonicalUrl: null,
    jsonLd: [],
    microdata: [],
    youtube: emptyYouTube(),
  };
}
