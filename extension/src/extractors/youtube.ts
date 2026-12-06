import { detectSite } from "../page/page-info";
import {
  cleanText,
  firstText,
  jsonLdTypes,
  metaText,
  metaValue,
  sameTitle,
  stripSiteSuffix,
  TITLE_MAX_LENGTH,
} from "./helpers";
import type {
  Extractor,
  ExtractionContext,
  PageMetadata,
  PageSnapshot,
  SuggestedType,
} from "./types";
import {
  parseYouTubeUrl,
  youtubeThumbnailUrl,
  type YouTubeUrlInfo,
} from "./youtube-url";
import { normalizePageUrl, resolveHttpUrl } from "./url";

const TITLE_SUFFIXES = ["YouTube Music", "YouTube"];

function isExplicitPodcast(
  snapshot: PageSnapshot,
  info: YouTubeUrlInfo,
): boolean {
  if (info.kind === "podcast") {
    return true;
  }

  if (snapshot.youtube.hasPodcastMarker) {
    return true;
  }

  if (jsonLdTypes(snapshot).some((type) => type.includes("podcast"))) {
    return true;
  }

  const ogType = (metaValue(snapshot, "og:type") ?? "").toLowerCase();
  return ogType.includes("podcast");
}

function hasWeakPodcastHint(
  title: string | null,
  description: string | null,
  documentTitle: string,
): boolean {
  return [title, description, documentTitle]
    .filter((value): value is string => Boolean(value))
    .join(" ")
    .toLowerCase()
    .includes("podcast");
}

function classifyType(
  info: YouTubeUrlInfo,
  explicitPodcast: boolean,
  weakPodcastHint: boolean,
): SuggestedType | null {
  if (explicitPodcast) {
    return "Podcast";
  }

  if (info.kind === "video" || info.kind === "shorts") {
    return "Video";
  }

  if (info.kind === "playlist") {
    // A playlist whose title says "podcast" but that carries no explicit
    // podcast marker is ambiguous. Do not force Course or Podcast.
    return weakPodcastHint ? null : "Course";
  }

  return null;
}

function parseCanonical(snapshot: PageSnapshot): YouTubeUrlInfo | null {
  if (!snapshot.canonicalUrl) {
    return null;
  }

  try {
    return parseYouTubeUrl(new URL(snapshot.canonicalUrl));
  } catch {
    return null;
  }
}

function thumbnailFor(
  snapshot: PageSnapshot,
  info: YouTubeUrlInfo,
  context: ExtractionContext,
): string | null {
  if (info.videoId) {
    return youtubeThumbnailUrl(info.videoId);
  }

  return (
    resolveHttpUrl(snapshot.youtube.playlistThumbnailUrl, context.activeUrl) ??
    resolveHttpUrl(metaValue(snapshot, "og:image", "twitter:image"), context.activeUrl) ??
    resolveHttpUrl(snapshot.jsonLd.image, context.activeUrl)
  );
}

export const youtubeExtractor: Extractor = {
  name: "youtube",

  matches(url: URL): boolean {
    return detectSite(url.hostname) === "youtube";
  },

  async extract(context: ExtractionContext): Promise<PageMetadata> {
    const activeUrl = normalizePageUrl(context.activeUrl);
    let info: YouTubeUrlInfo = {
      kind: "other",
      videoId: null,
      playlistId: null,
    };

    try {
      info = parseYouTubeUrl(new URL(context.activeUrl));
    } catch {
      // Fall through with the generic YouTube result below.
    }

    const canonical = parseCanonical(context.snapshot);
    const staleVideo = Boolean(
      info.videoId &&
        canonical?.videoId &&
        info.videoId !== canonical.videoId,
    );
    const stalePlaylist = Boolean(
      !info.videoId &&
        info.playlistId &&
        canonical?.playlistId &&
        info.playlistId !== canonical.playlistId,
    );
    const stale = staleVideo || stalePlaylist;

    const liveTitle = cleanText(
      context.snapshot.youtube.liveTitle,
      TITLE_MAX_LENGTH,
    );
    const ogTitle = stripSiteSuffix(
      metaValue(context.snapshot, "og:title"),
      TITLE_SUFFIXES,
    );
    const documentTitle = stripSiteSuffix(
      context.snapshot.documentTitle,
      TITLE_SUFFIXES,
    );
    const tabTitle = stripSiteSuffix(context.tabTitle, TITLE_SUFFIXES);
    let title = firstText(liveTitle, ogTitle, documentTitle, tabTitle);

    const titleConflict = Boolean(
      liveTitle && ogTitle && !sameTitle(liveTitle, ogTitle),
    );
    const needsOEmbed = Boolean(
      info.videoId && (stale || !title || titleConflict),
    );

    let warning: string | null = null;
    let thumbnailUrl = thumbnailFor(context.snapshot, info, context);
    let publication =
      cleanText(context.snapshot.youtube.channelName, TITLE_MAX_LENGTH) ??
      metaText(context.snapshot, "og:site_name") ??
      "YouTube";

    if (needsOEmbed && info.videoId) {
      const videoUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(info.videoId)}`;
      const oEmbed = await context.fetchYouTubeOEmbed(videoUrl);

      if (oEmbed) {
        title = cleanText(oEmbed.title, TITLE_MAX_LENGTH) ?? title;
        thumbnailUrl = oEmbed.thumbnailUrl ?? thumbnailUrl;
        publication = oEmbed.authorName ?? publication;
      } else if (stale) {
        warning =
          "YouTube may have changed since the page metadata was updated. Reopen the popup to refresh.";
      }
    }

    if (!title) {
      title =
        info.kind === "playlist"
          ? "YouTube playlist"
          : info.kind === "video" || info.kind === "shorts"
            ? "YouTube video"
            : "YouTube";
    }

    const description = metaText(
      context.snapshot,
      "og:description",
      "description",
      "twitter:description",
    ) ?? cleanText(context.snapshot.jsonLd.description);

    const explicitPodcast = isExplicitPodcast(context.snapshot, info);
    const weakPodcastHint = hasWeakPodcastHint(
      title,
      description,
      context.snapshot.documentTitle,
    );

    return {
      title,
      url: activeUrl || normalizePageUrl(context.snapshot.url),
      type: classifyType(info, explicitPodcast, weakPodcastHint),
      description,
      thumbnailUrl,
      publication,
      warning,
    };
  },
};
