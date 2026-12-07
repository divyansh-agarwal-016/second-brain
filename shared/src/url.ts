/**
 * URL normalisation shared by the extension (the URL it saves) and the backend
 * (duplicate detection), so both sides agree on when two links are the same.
 * Free of dependencies, so any bundle can import it.
 */

const TRACKING_PARAM_PREFIX = "utm_";
const TRACKING_PARAMS = new Set(["si", "fbclid", "gclid"]);

function isTrackingParam(name: string): boolean {
  const lower = name.toLowerCase();
  return lower.startsWith(TRACKING_PARAM_PREFIX) || TRACKING_PARAMS.has(lower);
}

/** The parameter name of one raw `name=value` query segment, decoded. */
function segmentName(segment: string): string {
  const raw = segment.split("=", 1)[0]!.replace(/\+/g, " ");
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/**
 * Removes tracking parameters from the raw query string, leaving every other
 * segment exactly as written: same encoding (`%20` stays `%20`, `+` stays
 * `+`), same `name` versus `name=`, same order. Re-serialising through
 * URLSearchParams would rewrite all of these, but only when a tracking
 * parameter happened to be present, so the same page normalised differently
 * with and without one. Empty segments (`a=1&&b=2`, a trailing `&` or a bare
 * `?`) carry nothing and are dropped.
 */
function withoutTrackingParams(url: URL): void {
  const kept = url.search
    .slice(1)
    .split("&")
    .filter((segment) => segment !== "" && !isTrackingParam(segmentName(segment)));
  url.search = kept.length > 0 ? `?${kept.join("&")}` : "";
}

const YOUTUBE_VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_LIST_ID = /^[A-Za-z0-9_-]+$/;
/** Hosts whose /watch, /playlist, /embed and /live pages are the same YouTube pages. */
const YOUTUBE_WEB_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com"]);
const YOUTUBE_CANONICAL_ORIGIN = "https://www.youtube.com";

/**
 * A `list` worth keeping: a real playlist, not one YouTube generates around
 * the viewer. Mixes ("RD…", opened from recommendations) and the personal
 * Watch later / Liked lists say nothing about what was saved.
 */
function meaningfulListId(value: string | null): string | null {
  if (!value || !YOUTUBE_LIST_ID.test(value)) {
    return null;
  }
  return value.startsWith("RD") || value === "WL" || value === "LL" || value === "LM"
    ? null
    : value;
}

/**
 * The single form a YouTube video or playlist link is stored and compared in:
 * `https://www.youtube.com/watch?v=ID`, plus `&list=ID` for a video opened in
 * a playlist, or `https://www.youtube.com/playlist?list=ID`. Every other
 * parameter (t, pp, feature, themeRefresh, start_radio, index, ...) and the
 * fragment are dropped: they change where playback starts or how the page
 * was reached, not what it is. Returns null for any other URL, including
 * Shorts, channels and YouTube pages without a valid id; those keep the
 * generic normalisation.
 */
function canonicalYouTubeUrl(url: URL): string | null {
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  const path = url.pathname.replace(/\/+$/, "");
  const list = meaningfulListId(url.searchParams.get("list"));
  let videoId: string | null = null;

  if (host === "youtu.be") {
    videoId = path.split("/").filter(Boolean)[0] ?? null;
  } else if (YOUTUBE_WEB_HOSTS.has(host)) {
    if (path === "/watch") {
      videoId = url.searchParams.get("v");
    } else if (path === "/playlist") {
      return list ? `${YOUTUBE_CANONICAL_ORIGIN}/playlist?list=${list}` : null;
    } else {
      videoId = path.match(/^\/(?:embed|live)\/([^/]+)$/)?.[1] ?? null;
    }
  } else {
    return null;
  }

  if (!videoId || !YOUTUBE_VIDEO_ID.test(videoId)) {
    return null;
  }
  return `${YOUTUBE_CANONICAL_ORIGIN}/watch?v=${videoId}${list ? `&list=${list}` : ""}`;
}

/**
 * The ids a normalised YouTube link is identified by, or null when the link
 * is not a canonical YouTube video or playlist. The backend's duplicate check
 * searches Notion by these ids, so links stored in any other YouTube form
 * (youtu.be, extra parameters) are found and then compared exactly.
 */
export function youtubeIds(
  normalizedUrl: string,
): { videoId: string | null; playlistId: string | null } | null {
  let url: URL;
  try {
    url = new URL(normalizedUrl);
  } catch {
    return null;
  }
  if (url.origin !== YOUTUBE_CANONICAL_ORIGIN || canonicalYouTubeUrl(url) !== url.href) {
    return null;
  }
  return {
    videoId: url.pathname === "/watch" ? url.searchParams.get("v") : null,
    playlistId: url.searchParams.get("list"),
  };
}

/**
 * Normalises a page URL for saving and duplicate comparison:
 * - YouTube videos and playlists become one canonical URL (see
 *   canonicalYouTubeUrl), so youtu.be links and links with extra parameters
 *   name the same video. A video inside a playlist keeps its playlist.
 * - Elsewhere, only the tracking parameters (utm_*, si, fbclid, gclid) are
 *   removed; everything else, including the fragment, is kept as written.
 */
export function normalizePageUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return "";
  }

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return trimmed;
  }

  const youtube = canonicalYouTubeUrl(url);
  if (youtube) {
    return youtube;
  }

  withoutTrackingParams(url);
  return url.toString();
}
