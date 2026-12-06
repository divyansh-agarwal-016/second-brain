export type YouTubePageKind =
  | "video"
  | "shorts"
  | "playlist"
  | "podcast"
  | "other";

export interface YouTubeUrlInfo {
  kind: YouTubePageKind;
  videoId: string | null;
  playlistId: string | null;
}

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const PLAYLIST_ID = /^[A-Za-z0-9_-]+$/;

function cleanHostname(hostname: string): string {
  return hostname.toLowerCase().replace(/\.$/, "");
}

function isYouTubeHost(hostname: string): boolean {
  return (
    hostname === "youtube.com" ||
    hostname.endsWith(".youtube.com") ||
    hostname === "youtu.be"
  );
}

function validVideoId(value: string | null | undefined): string | null {
  return value && VIDEO_ID.test(value) ? value : null;
}

function validPlaylistId(value: string | null | undefined): string | null {
  return value && PLAYLIST_ID.test(value) ? value : null;
}

export function isYouTubeUrl(url: URL): boolean {
  return isYouTubeHost(cleanHostname(url.hostname));
}

export function parseYouTubeUrl(url: URL): YouTubeUrlInfo {
  const hostname = cleanHostname(url.hostname);
  const path = url.pathname;
  const playlistId = validPlaylistId(url.searchParams.get("list"));

  if (!isYouTubeHost(hostname)) {
    return { kind: "other", videoId: null, playlistId: null };
  }

  if (hostname === "youtu.be") {
    // youtu.be only ever links to a video. Without a valid id it is not one.
    const id = validVideoId(path.split("/").filter(Boolean)[0]);
    return id
      ? { kind: "video", videoId: id, playlistId }
      : { kind: "other", videoId: null, playlistId: null };
  }

  if (path.replace(/\/+$/, "") === "/watch") {
    const videoId = validVideoId(url.searchParams.get("v"));
    if (videoId) {
      return { kind: "video", videoId, playlistId };
    }
    return playlistId
      ? { kind: "playlist", videoId: null, playlistId }
      : { kind: "other", videoId: null, playlistId: null };
  }

  const shortsMatch = path.match(/^\/shorts\/([^/]+)/);
  if (shortsMatch?.[1]) {
    return {
      kind: "shorts",
      videoId: validVideoId(shortsMatch[1]),
      playlistId,
    };
  }

  const videoPathMatch = path.match(/^\/(?:embed|live)\/([^/]+)/);
  if (videoPathMatch?.[1]) {
    return {
      kind: "video",
      videoId: validVideoId(videoPathMatch[1]),
      playlistId,
    };
  }

  if (path.replace(/\/+$/, "") === "/playlist") {
    return playlistId
      ? { kind: "playlist", videoId: null, playlistId }
      : { kind: "other", videoId: null, playlistId: null };
  }

  if (path === "/podcasts" || path === "/podcast") {
    return { kind: "podcast", videoId: null, playlistId };
  }

  // A `list` parameter without a video is a playlist wherever YouTube puts it.
  if (playlistId) {
    return { kind: "playlist", videoId: null, playlistId };
  }

  return { kind: "other", videoId: null, playlistId: null };
}

export function youtubeThumbnailUrl(videoId: string): string {
  return `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg`;
}
