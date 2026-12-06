import {
  cleanText,
  firstText,
  jsonLdTypes,
  metaText,
  metaValue,
  selectContentNode,
  siteOf,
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

/**
 * Signed-in YouTube prefixes document.title with an unread-notification
 * count, e.g. "(3) " or "(9+) ". Capped at two digits so a title that really
 * starts with a year, such as "(2024) Review", is left alone.
 */
const NOTIFICATION_COUNT = /^\(\d{1,2}\+?\)\s+/;

export const STALE_WARNING =
  "YouTube's page details may be out of date after in-page navigation. Reopen the popup to refresh, and check the title before saving.";

interface PageTitle {
  /** Title with the " - YouTube" suffix removed. */
  raw: string | null;
  /** `raw` with a leading notification count also removed. */
  clean: string | null;
}

function youtubeTitle(value: string | null | undefined): PageTitle {
  const raw = stripSiteSuffix(value ?? null, TITLE_SUFFIXES);
  const clean = raw ? raw.replace(NOTIFICATION_COUNT, "").trim() || raw : null;
  return { raw, clean };
}

function matchesAny(
  title: string,
  candidates: ReadonlyArray<string | null>,
): boolean {
  const wanted = title.toLowerCase();
  return candidates.some(
    (candidate) => candidate !== null && candidate.toLowerCase() === wanted,
  );
}

/**
 * Podcast needs clear evidence: the podcasts URL, a podcast element in the
 * live page, or (only when the page head is current) podcast structured data
 * or og:type. A title that merely contains "podcast" is not evidence.
 */
function isExplicitPodcast(
  snapshot: PageSnapshot,
  info: YouTubeUrlInfo,
  headIsCurrent: boolean,
): boolean {
  if (info.kind === "podcast" || snapshot.youtube.hasPodcastMarker) {
    return true;
  }

  if (!headIsCurrent) {
    return false;
  }

  if (jsonLdTypes(snapshot).some((type) => type.includes("podcast"))) {
    return true;
  }

  const ogType = (metaValue(snapshot, "og:type") ?? "").toLowerCase();
  return ogType.includes("podcast");
}

function classifyType(
  info: YouTubeUrlInfo,
  explicitPodcast: boolean,
): SuggestedType | null {
  if (explicitPodcast) {
    return "Podcast";
  }

  if (info.kind === "video" || info.kind === "shorts") {
    return "Video";
  }

  if (info.kind === "playlist") {
    return "Course";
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

function isPlaylistPath(pageUrl: string): boolean {
  try {
    return new URL(pageUrl).pathname.replace(/\/+$/, "") === "/playlist";
  } catch {
    return false;
  }
}

/**
 * Videos and other pages: the channel, then the site name, then "YouTube".
 *
 * Playlists: only the owner the collector read from the visible playlist
 * header on a /playlist page. Any other channel name on the page belongs to a
 * video (a hidden watch page, the miniplayer, a list entry), so with no header
 * owner the publication is left empty rather than guessed.
 */
function publicationFor(snapshot: PageSnapshot, info: YouTubeUrlInfo): string | null {
  const channel = cleanText(snapshot.youtube.channelName, TITLE_MAX_LENGTH);

  if (info.kind === "playlist") {
    return isPlaylistPath(snapshot.url) ? channel : null;
  }

  return channel ?? metaText(snapshot, "og:site_name") ?? "YouTube";
}

function thumbnailFor(
  snapshot: PageSnapshot,
  info: YouTubeUrlInfo,
  activeUrl: string,
  headIsCurrent: boolean,
): string | null {
  if (info.videoId) {
    return youtubeThumbnailUrl(info.videoId);
  }

  const live = resolveHttpUrl(snapshot.youtube.playlistThumbnailUrl, activeUrl);
  if (live || !headIsCurrent) {
    return live;
  }

  return (
    resolveHttpUrl(metaValue(snapshot, "og:image", "twitter:image"), activeUrl) ??
    resolveHttpUrl(selectContentNode(snapshot.jsonLd)?.image, activeUrl)
  );
}

export const youtubeExtractor: Extractor = {
  name: "youtube",

  matches(url: URL): boolean {
    return siteOf(url) === "youtube";
  },

  async extract(context: ExtractionContext): Promise<PageMetadata> {
    const { snapshot } = context;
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

    // The active URL is the source of truth. YouTube is a single-page app: on
    // in-page navigation it updates the URL, document.title and the visible
    // heading, but the <head> meta tags, canonical link and JSON-LD can keep
    // describing the previous item.
    const canonical = parseCanonical(snapshot);
    const staleCanonical = Boolean(
      (info.videoId && canonical?.videoId && info.videoId !== canonical.videoId) ||
        (!info.videoId &&
          info.playlistId &&
          canonical?.playlistId &&
          info.playlistId !== canonical.playlistId),
    );

    const liveTitle = cleanText(snapshot.youtube.liveTitle, TITLE_MAX_LENGTH);
    const ogTitle = stripSiteSuffix(metaValue(snapshot, "og:title"), TITLE_SUFFIXES);
    const documentTitle = youtubeTitle(snapshot.documentTitle);
    const tabTitle = youtubeTitle(context.tabTitle);
    // document.title, or the tab's title when no snapshot could be collected.
    const pageTitle = documentTitle.clean ? documentTitle : tabTitle;

    // The visible heading and document.title should name the same item.
    const liveConflict = Boolean(
      liveTitle &&
        pageTitle.clean &&
        !matchesAny(liveTitle, [pageTitle.raw, pageTitle.clean]),
    );
    // og:title should name whatever the page currently shows.
    const ogConflict = Boolean(
      ogTitle &&
        (liveTitle || pageTitle.clean) &&
        !matchesAny(ogTitle, [liveTitle, pageTitle.raw, pageTitle.clean]),
    );

    const headIsCurrent = !staleCanonical && !ogConflict;
    const consistent = headIsCurrent && !liveConflict;

    // When sources disagree, prefer document.title: it is a single value that
    // tracks navigation, while heading selectors can match a hidden element
    // left over from a previous page.
    let title = consistent
      ? firstText(liveTitle, ogTitle, documentTitle.clean, tabTitle.clean)
      : firstText(pageTitle.clean, liveTitle);

    let thumbnailUrl = thumbnailFor(snapshot, info, context.activeUrl, headIsCurrent);
    let publication = publicationFor(snapshot, info);

    let confirmedByOEmbed = false;
    if (info.videoId && (!consistent || !title)) {
      const videoUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(info.videoId)}`;
      const oEmbed = await context.fetchYouTubeOEmbed(videoUrl);

      if (oEmbed) {
        confirmedByOEmbed = true;
        title = cleanText(oEmbed.title, TITLE_MAX_LENGTH) ?? title;
        thumbnailUrl = oEmbed.thumbnailUrl ?? thumbnailUrl;
        publication = oEmbed.authorName ?? publication;
      }
    }

    const warning =
      !consistent && !confirmedByOEmbed && (info.videoId || info.playlistId)
        ? STALE_WARNING
        : null;

    if (!title) {
      title =
        info.kind === "playlist"
          ? "YouTube playlist"
          : info.kind === "video" || info.kind === "shorts"
            ? "YouTube video"
            : "YouTube";
    }

    // Descriptions only come from the head and JSON-LD, so they are dropped
    // whenever the page might be showing a different item. oEmbed has none.
    const description = consistent
      ? (metaText(snapshot, "og:description", "description", "twitter:description") ??
        cleanText(selectContentNode(snapshot.jsonLd)?.description))
      : null;

    return {
      title,
      url: activeUrl || normalizePageUrl(snapshot.url),
      type: classifyType(info, isExplicitPodcast(snapshot, info, headIsCurrent)),
      description,
      thumbnailUrl,
      publication,
      warning,
    };
  },
};
