import { beforeAll, describe, expect, it } from "vitest";
import { STALE_WARNING, youtubeExtractor } from "../../src/extractors/youtube";
import { createFallbackSnapshot } from "../../src/extractors/snapshot";
import {
  disableNetwork,
  makeContext,
  makeSnapshot,
  node,
} from "../fixtures/snapshots";

const VIDEO_ID = "aBcDeFgHiJ1";
const NEW_ID = "NEWvideo001";
const OLD_ID = "OLDvideo001";
const SHORTS_ID = "sHoRtId0001";

const watchUrl = (id: string) => `https://www.youtube.com/watch?v=${id}`;
const hq = (id: string) => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

beforeAll(disableNetwork);

/** A watch page as the collector sees it after a fresh, full page load. */
function videoPage(activeUrl = `${watchUrl(VIDEO_ID)}&si=share123`) {
  return makeSnapshot(activeUrl, {
    documentTitle: "Building a Second Brain in 10 Minutes - YouTube",
    canonicalUrl: watchUrl(VIDEO_ID),
    meta: {
      "og:title": "Building a Second Brain in 10 Minutes",
      "og:description": "A short walkthrough of capturing notes into Notion.",
      "og:image": `https://i.ytimg.com/vi/${VIDEO_ID}/maxresdefault.jpg`,
      "og:site_name": "YouTube",
      "og:type": "video.other",
    },
    youtube: {
      liveTitle: "Building a Second Brain in 10 Minutes",
      channelName: "Notes Channel",
    },
  });
}

describe("youtube extractor: regular video", () => {
  it("extracts video metadata from a fresh page", async () => {
    const { context, fetchYouTubeOEmbed } = makeContext(videoPage());

    expect(await youtubeExtractor.extract(context)).toEqual({
      title: "Building a Second Brain in 10 Minutes",
      url: watchUrl(VIDEO_ID),
      type: "Video",
      description: "A short walkthrough of capturing notes into Notion.",
      thumbnailUrl: hq(VIDEO_ID),
      publication: "Notes Channel",
      warning: null,
    });
    expect(fetchYouTubeOEmbed).not.toHaveBeenCalled();
  });

  it("classifies a video inside a playlist as Video and keeps v and list", async () => {
    const activeUrl = `${watchUrl(VIDEO_ID)}&list=PLcourse123&index=2&si=x`;
    // YouTube's canonical URL omits list; that alone must not look stale.
    const { context, fetchYouTubeOEmbed } = makeContext(videoPage(activeUrl));

    const result = await youtubeExtractor.extract(context);

    expect(result.type).toBe("Video");
    // index only says where the video sits in the list: dropped (B1).
    expect(result.url).toBe(`${watchUrl(VIDEO_ID)}&list=PLcourse123`);
    expect(result.warning).toBeNull();
    expect(fetchYouTubeOEmbed).not.toHaveBeenCalled();
  });

  it("falls back to JSON-LD for the description", async () => {
    const snapshot = makeSnapshot(watchUrl(VIDEO_ID), {
      documentTitle: "Some video - YouTube",
      youtube: { liveTitle: "Some video" },
      jsonLd: [{ types: ["VideoObject"], description: "From structured data." }],
    });

    const result = await youtubeExtractor.extract(makeContext(snapshot).context);

    expect(result.description).toBe("From structured data.");
  });

  it("derives the thumbnail from the video id rather than page metadata", async () => {
    const result = await youtubeExtractor.extract(makeContext(videoPage()).context);
    expect(result.thumbnailUrl).toBe(hq(VIDEO_ID));
  });

  it("uses og:site_name when the channel name is unavailable", async () => {
    const snapshot = makeSnapshot(watchUrl(VIDEO_ID), {
      documentTitle: "Some video - YouTube",
      meta: { "og:site_name": "YouTube" },
      youtube: { liveTitle: "Some video" },
    });

    const result = await youtubeExtractor.extract(makeContext(snapshot).context);
    expect(result.publication).toBe("YouTube");
  });

  it("strips the YouTube suffix from a tab-only title", async () => {
    // Script injection failed: only the tab's own title is available.
    const snapshot = makeSnapshot(watchUrl(VIDEO_ID), {
      documentTitle: "Building a Second Brain - YouTube",
    });
    const { context, fetchYouTubeOEmbed } = makeContext(snapshot);

    const result = await youtubeExtractor.extract(context);

    expect(result.title).toBe("Building a Second Brain");
    expect(fetchYouTubeOEmbed).not.toHaveBeenCalled();
  });

  it("strips YouTube's unread-notification count from a tab-only title", async () => {
    // Signed-in YouTube prefixes document.title with "(N) ".
    const snapshot = makeSnapshot(watchUrl(VIDEO_ID), {
      documentTitle: "(3) Building a Second Brain - YouTube",
    });

    const result = await youtubeExtractor.extract(makeContext(snapshot).context);

    expect(result.title).toBe("Building a Second Brain");
  });
});

describe("youtube extractor: Shorts", () => {
  it("extracts Shorts metadata as Video", async () => {
    const url = `https://www.youtube.com/shorts/${SHORTS_ID}`;
    const snapshot = makeSnapshot(`${url}?si=share`, {
      documentTitle: "Quick Notion tip #shorts - YouTube",
      canonicalUrl: url,
      meta: {
        "og:title": "Quick Notion tip #shorts",
        "og:description": "One shortcut that saves time.",
      },
      youtube: { liveTitle: "Quick Notion tip #shorts", channelName: "Tips" },
    });
    const { context, fetchYouTubeOEmbed } = makeContext(snapshot);

    expect(await youtubeExtractor.extract(context)).toEqual({
      title: "Quick Notion tip #shorts",
      url,
      type: "Video",
      description: "One shortcut that saves time.",
      thumbnailUrl: hq(SHORTS_ID),
      publication: "Tips",
      warning: null,
    });
    expect(fetchYouTubeOEmbed).not.toHaveBeenCalled();
  });

  it("asks oEmbed for the canonical watch URL when Shorts metadata is missing", async () => {
    const snapshot = makeSnapshot(`https://www.youtube.com/shorts/${SHORTS_ID}`);
    const { context, fetchYouTubeOEmbed } = makeContext(snapshot, {
      oEmbed: {
        title: "Quick Notion tip",
        thumbnailUrl: hq(SHORTS_ID),
        authorName: "Tips",
        providerName: "YouTube",
      },
    });

    const result = await youtubeExtractor.extract(context);

    expect(fetchYouTubeOEmbed).toHaveBeenCalledExactlyOnceWith(watchUrl(SHORTS_ID));
    expect(result).toMatchObject({
      title: "Quick Notion tip",
      type: "Video",
      publication: "Tips",
    });
  });
});

describe("youtube extractor: playlists", () => {
  function playlistPage() {
    const url = "https://www.youtube.com/playlist?list=PLcourse123";
    return makeSnapshot(`${url}&si=share`, {
      documentTitle: "Intro to Distributed Systems - YouTube",
      canonicalUrl: url,
      meta: {
        "og:title": "Intro to Distributed Systems",
        "og:description": "A 12-part lecture series.",
        "og:image": "https://i.ytimg.com/vi/firstvid000/hqdefault.jpg",
      },
      youtube: {
        liveTitle: "Intro to Distributed Systems",
        channelName: "Systems Lab",
        playlistThumbnailUrl: "https://i.ytimg.com/vi/firstvid000/hqdefault.jpg?sqp=abc",
      },
    });
  }

  it("extracts playlist metadata as Course", async () => {
    const { context, fetchYouTubeOEmbed } = makeContext(playlistPage());

    expect(await youtubeExtractor.extract(context)).toEqual({
      title: "Intro to Distributed Systems",
      url: "https://www.youtube.com/playlist?list=PLcourse123",
      type: "Course",
      description: "A 12-part lecture series.",
      thumbnailUrl: "https://i.ytimg.com/vi/firstvid000/hqdefault.jpg?sqp=abc",
      publication: "Systems Lab",
      warning: null,
    });
    // oEmbed is video-only.
    expect(fetchYouTubeOEmbed).not.toHaveBeenCalled();
  });

  it("falls back to og:image for the playlist thumbnail", async () => {
    const snapshot = playlistPage();
    snapshot.youtube.playlistThumbnailUrl = null;

    const result = await youtubeExtractor.extract(makeContext(snapshot).context);
    expect(result.thumbnailUrl).toBe("https://i.ytimg.com/vi/firstvid000/hqdefault.jpg");
  });
});

describe("youtube extractor: missing metadata", () => {
  it("returns a usable video result when nothing is available and oEmbed fails", async () => {
    const { context, fetchYouTubeOEmbed } = makeContext(
      makeSnapshot(watchUrl(VIDEO_ID)),
    );

    expect(await youtubeExtractor.extract(context)).toEqual({
      title: "YouTube video",
      url: watchUrl(VIDEO_ID),
      type: "Video",
      description: null,
      thumbnailUrl: hq(VIDEO_ID),
      publication: "YouTube",
      warning: null,
    });
    expect(fetchYouTubeOEmbed).toHaveBeenCalledExactlyOnceWith(watchUrl(VIDEO_ID));
  });

  it("fills a missing video title from oEmbed", async () => {
    const { context } = makeContext(makeSnapshot(watchUrl(VIDEO_ID)), {
      oEmbed: {
        title: "Title from oEmbed",
        thumbnailUrl: "https://i.ytimg.com/vi/aBcDeFgHiJ1/hqdefault.jpg",
        authorName: "oEmbed Channel",
        providerName: "YouTube",
      },
    });

    expect(await youtubeExtractor.extract(context)).toMatchObject({
      title: "Title from oEmbed",
      publication: "oEmbed Channel",
      type: "Video",
      warning: null,
    });
  });

  it("returns a usable playlist result with no metadata", async () => {
    const result = await youtubeExtractor.extract(
      makeContext(makeSnapshot("https://www.youtube.com/playlist?list=PLcourse123")).context,
    );

    expect(result).toEqual({
      title: "YouTube playlist",
      url: "https://www.youtube.com/playlist?list=PLcourse123",
      type: "Course",
      description: null,
      thumbnailUrl: null,
      // No playlist owner was found, so nothing is guessed (see "playlist publication").
      publication: null,
      warning: null,
    });
  });

  it("does not guess a type for non-content YouTube pages", async () => {
    const result = await youtubeExtractor.extract(
      makeContext(
        makeSnapshot("https://www.youtube.com/@somechannel", {
          documentTitle: "Some Channel - YouTube",
        }),
      ).context,
    );

    expect(result).toMatchObject({ title: "Some Channel", type: null });
  });
});

describe("youtube extractor: podcast classification", () => {
  it("classifies a watch page with an explicit podcast marker as Podcast", async () => {
    const snapshot = videoPage();
    snapshot.youtube.hasPodcastMarker = true;

    const result = await youtubeExtractor.extract(makeContext(snapshot).context);
    expect(result.type).toBe("Podcast");
  });

  it("classifies PodcastEpisode structured data as Podcast", async () => {
    const snapshot = videoPage();
    snapshot.jsonLd = [node({ types: ["PodcastEpisode"] })];

    const result = await youtubeExtractor.extract(makeContext(snapshot).context);
    expect(result.type).toBe("Podcast");
  });

  it("classifies the podcasts hub as Podcast", async () => {
    const result = await youtubeExtractor.extract(
      makeContext(
        makeSnapshot("https://www.youtube.com/podcasts", {
          documentTitle: "Podcasts - YouTube",
        }),
      ).context,
    );
    expect(result.type).toBe("Podcast");
  });

  it("classifies a playlist with an explicit podcast marker as Podcast", async () => {
    const snapshot = makeSnapshot("https://www.youtube.com/playlist?list=PLshow", {
      documentTitle: "The Systems Show - YouTube",
      youtube: { liveTitle: "The Systems Show", hasPodcastMarker: true },
    });

    const result = await youtubeExtractor.extract(makeContext(snapshot).context);
    expect(result.type).toBe("Podcast");
  });

  it("keeps a video whose title merely mentions podcast as Video", async () => {
    const snapshot = makeSnapshot(watchUrl(VIDEO_ID), {
      documentTitle: "My podcast setup tour - YouTube",
      youtube: { liveTitle: "My podcast setup tour" },
    });

    const result = await youtubeExtractor.extract(makeContext(snapshot).context);
    expect(result.type).toBe("Video");
  });

  it("keeps a playlist whose title merely mentions podcast as Course", async () => {
    // Spec: playlists are Course; Podcast only when clearly identifiable.
    const snapshot = makeSnapshot("https://www.youtube.com/playlist?list=PLclips", {
      documentTitle: "Best podcast clips - YouTube",
      youtube: { liveTitle: "Best podcast clips" },
    });

    const result = await youtubeExtractor.extract(makeContext(snapshot).context);
    expect(result.type).toBe("Course");
  });
});

describe("youtube extractor: stale SPA metadata", () => {
  /**
   * The user watched OLD_ID, then clicked through to NEW_ID without a reload.
   * YouTube updated the URL, document.title and the visible h1, but left the
   * <head> meta tags and canonical link describing the previous video.
   */
  function navigatedPage() {
    return makeSnapshot(watchUrl(NEW_ID), {
      documentTitle: "New video title - YouTube",
      canonicalUrl: watchUrl(OLD_ID),
      meta: {
        "og:title": "Old video title",
        "og:description": "Description of the old video.",
        "og:image": hq(OLD_ID),
      },
      youtube: { liveTitle: "New video title", channelName: "New Channel" },
    });
  }

  const newOEmbed = {
    title: "New video title",
    thumbnailUrl: hq(NEW_ID),
    authorName: "New Channel",
    providerName: "YouTube",
  };

  it("detects a stale canonical URL and asks oEmbed about the active video", async () => {
    const { context, fetchYouTubeOEmbed } = makeContext(navigatedPage(), {
      oEmbed: newOEmbed,
    });

    const result = await youtubeExtractor.extract(context);

    expect(fetchYouTubeOEmbed).toHaveBeenCalledExactlyOnceWith(watchUrl(NEW_ID));
    expect(result).toMatchObject({
      title: "New video title",
      url: watchUrl(NEW_ID),
      type: "Video",
      thumbnailUrl: hq(NEW_ID),
      publication: "New Channel",
      warning: null,
    });
  });

  it("prefers oEmbed's title over the live DOM title on a stale page", async () => {
    const { context } = makeContext(navigatedPage(), {
      oEmbed: { ...newOEmbed, title: "New video title (from oEmbed)" },
    });

    const result = await youtubeExtractor.extract(context);
    expect(result.title).toBe("New video title (from oEmbed)");
  });

  it("does not return the previous video's description on a stale page", async () => {
    const { context } = makeContext(navigatedPage(), { oEmbed: newOEmbed });

    const result = await youtubeExtractor.extract(context);

    expect(result.description).not.toBe("Description of the old video.");
  });

  it("warns when the page is stale and oEmbed is unavailable", async () => {
    const { context, fetchYouTubeOEmbed } = makeContext(navigatedPage());

    const result = await youtubeExtractor.extract(context);

    expect(fetchYouTubeOEmbed).toHaveBeenCalledOnce();
    expect(result.warning).toMatch(/Reopen the popup/);
    expect(result.url).toBe(watchUrl(NEW_ID));
    expect(result.thumbnailUrl).toBe(hq(NEW_ID));
  });

  it("asks oEmbed when the live title and og:title disagree without a canonical URL", async () => {
    const snapshot = navigatedPage();
    snapshot.canonicalUrl = null;
    const { context, fetchYouTubeOEmbed } = makeContext(snapshot, {
      oEmbed: newOEmbed,
    });

    await youtubeExtractor.extract(context);

    expect(fetchYouTubeOEmbed).toHaveBeenCalledExactlyOnceWith(watchUrl(NEW_ID));
  });

  it("asks oEmbed when the live DOM title disagrees with document.title", async () => {
    // The visible h1 still shows the previous video while document.title and
    // the URL have already moved on. No og:title or canonical to compare.
    const snapshot = makeSnapshot(watchUrl(NEW_ID), {
      documentTitle: "New video title - YouTube",
      youtube: { liveTitle: "Old video title" },
    });
    const { context, fetchYouTubeOEmbed } = makeContext(snapshot, {
      oEmbed: newOEmbed,
    });

    const result = await youtubeExtractor.extract(context);

    expect(fetchYouTubeOEmbed).toHaveBeenCalledOnce();
    expect(result.title).toBe("New video title");
  });

  it("flags a stale playlist page", async () => {
    // Navigated from playlist PLold to PLnew without a reload. oEmbed cannot
    // help with playlists, so the user must at least be warned.
    const snapshot = makeSnapshot("https://www.youtube.com/playlist?list=PLnew", {
      documentTitle: "Old playlist - YouTube",
      canonicalUrl: "https://www.youtube.com/playlist?list=PLold",
      meta: { "og:title": "Old playlist" },
      youtube: { liveTitle: "Old playlist" },
    });
    const { context, fetchYouTubeOEmbed } = makeContext(snapshot);

    const result = await youtubeExtractor.extract(context);

    expect(fetchYouTubeOEmbed).not.toHaveBeenCalled();
    expect(result.warning).not.toBeNull();
  });
});

describe("youtube extractor: notification counts", () => {
  it.each([
    ["(3) Building a Second Brain - YouTube", "Building a Second Brain"],
    ["(9+) Building a Second Brain - YouTube", "Building a Second Brain"],
    ["(42) Building a Second Brain - YouTube", "Building a Second Brain"],
  ])("strips the count from %s", async (documentTitle, expected) => {
    const result = await youtubeExtractor.extract(
      makeContext(makeSnapshot(watchUrl(VIDEO_ID), { documentTitle })).context,
    );
    expect(result.title).toBe(expected);
  });

  it("keeps a title that genuinely starts with a year in parentheses", async () => {
    const result = await youtubeExtractor.extract(
      makeContext(
        makeSnapshot(watchUrl(VIDEO_ID), { documentTitle: "(2024) Year in review - YouTube" }),
      ).context,
    );
    expect(result.title).toBe("(2024) Year in review");
  });

  it("does not treat a notification count as a stale title", async () => {
    const snapshot = videoPage();
    snapshot.documentTitle = "(3) Building a Second Brain in 10 Minutes - YouTube";
    const { context, fetchYouTubeOEmbed } = makeContext(snapshot);

    const result = await youtubeExtractor.extract(context);

    expect(fetchYouTubeOEmbed).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      title: "Building a Second Brain in 10 Minutes",
      description: "A short walkthrough of capturing notes into Notion.",
      warning: null,
    });
  });

  it("does not flag a live title that itself starts with a short number", async () => {
    // "(10) Tips" is a real title; document.title is "(10) Tips - YouTube".
    const snapshot = makeSnapshot(watchUrl(VIDEO_ID), {
      documentTitle: "(10) Tips for notes - YouTube",
      meta: { "og:title": "(10) Tips for notes" },
      youtube: { liveTitle: "(10) Tips for notes" },
    });
    const { context, fetchYouTubeOEmbed } = makeContext(snapshot);

    const result = await youtubeExtractor.extract(context);

    expect(fetchYouTubeOEmbed).not.toHaveBeenCalled();
    expect(result).toMatchObject({ title: "(10) Tips for notes", warning: null });
  });
});

describe("youtube extractor: stale SPA metadata, further cases", () => {
  it("uses document.title and warns when titles conflict and oEmbed fails", async () => {
    const snapshot = makeSnapshot(watchUrl(NEW_ID), {
      documentTitle: "New video title - YouTube",
      meta: { "og:description": "Description of the old video." },
      youtube: { liveTitle: "Old video title" },
    });
    const { context, fetchYouTubeOEmbed } = makeContext(snapshot);

    const result = await youtubeExtractor.extract(context);

    expect(fetchYouTubeOEmbed).toHaveBeenCalledOnce();
    expect(result).toMatchObject({
      title: "New video title",
      description: null,
      warning: STALE_WARNING,
    });
  });

  it("ignores stale JSON-LD descriptions", async () => {
    const snapshot = makeSnapshot(watchUrl(NEW_ID), {
      documentTitle: "New video title - YouTube",
      canonicalUrl: watchUrl(OLD_ID),
      jsonLd: [{ types: ["VideoObject"], description: "Old JSON-LD description." }],
      youtube: { liveTitle: "New video title" },
    });

    const result = await youtubeExtractor.extract(makeContext(snapshot).context);
    expect(result.description).toBeNull();
  });

  it("ignores a stale PodcastEpisode type left over from the previous page", async () => {
    // Previous page was a podcast episode; the new one is a regular video.
    const snapshot = makeSnapshot(watchUrl(NEW_ID), {
      documentTitle: "New video title - YouTube",
      canonicalUrl: watchUrl(OLD_ID),
      meta: { "og:title": "Old episode", "og:type": "podcast.episode" },
      jsonLd: [{ types: ["PodcastEpisode"], name: "Old episode" }],
      youtube: { liveTitle: "New video title" },
    });

    const result = await youtubeExtractor.extract(makeContext(snapshot).context);
    expect(result.type).toBe("Video");
  });

  it("still trusts a live podcast marker on a stale page", async () => {
    const snapshot = makeSnapshot(watchUrl(NEW_ID), {
      documentTitle: "New episode - YouTube",
      canonicalUrl: watchUrl(OLD_ID),
      youtube: { liveTitle: "New episode", hasPodcastMarker: true },
    });

    const result = await youtubeExtractor.extract(makeContext(snapshot).context);
    expect(result.type).toBe("Podcast");
  });

  it("does not use a stale og:image for a stale playlist", async () => {
    const snapshot = makeSnapshot("https://www.youtube.com/playlist?list=PLnew", {
      documentTitle: "New playlist - YouTube",
      canonicalUrl: "https://www.youtube.com/playlist?list=PLold",
      meta: {
        "og:title": "Old playlist",
        "og:description": "Old playlist description.",
        "og:image": "https://i.ytimg.com/vi/oldfirst000/hqdefault.jpg",
      },
      youtube: { liveTitle: "New playlist" },
    });

    expect(await youtubeExtractor.extract(makeContext(snapshot).context)).toMatchObject({
      title: "New playlist",
      type: "Course",
      description: null,
      thumbnailUrl: null,
      warning: STALE_WARNING,
    });
  });

  it("keeps the live playlist thumbnail on a stale playlist", async () => {
    const snapshot = makeSnapshot("https://www.youtube.com/playlist?list=PLnew", {
      documentTitle: "New playlist - YouTube",
      canonicalUrl: "https://www.youtube.com/playlist?list=PLold",
      youtube: {
        liveTitle: "New playlist",
        playlistThumbnailUrl: "https://i.ytimg.com/vi/newfirst000/hqdefault.jpg",
      },
    });

    const result = await youtubeExtractor.extract(makeContext(snapshot).context);
    expect(result.thumbnailUrl).toBe("https://i.ytimg.com/vi/newfirst000/hqdefault.jpg");
  });

  it("does not warn on a fresh playlist page", async () => {
    const snapshot = makeSnapshot("https://www.youtube.com/playlist?list=PLcourse123", {
      documentTitle: "Intro to Distributed Systems - YouTube",
      canonicalUrl: "https://www.youtube.com/playlist?list=PLcourse123",
      meta: { "og:title": "Intro to Distributed Systems" },
      youtube: { liveTitle: "Intro to Distributed Systems" },
    });

    const result = await youtubeExtractor.extract(makeContext(snapshot).context);
    expect(result.warning).toBeNull();
  });
});

describe("youtube extractor: playlist publication", () => {
  const PLAYLIST = "https://www.youtube.com/playlist?list=PLsystems20";

  it("uses the playlist owner read from the playlist header", async () => {
    const result = await youtubeExtractor.extract(
      makeContext(
        makeSnapshot(PLAYLIST, {
          documentTitle: "Systems Design 2.0 - YouTube",
          meta: { "og:title": "Systems Design 2.0", "og:site_name": "YouTube" },
          youtube: { liveTitle: "Systems Design 2.0", channelName: "Jordan has no life" },
        }),
      ).context,
    );

    expect(result).toMatchObject({
      title: "Systems Design 2.0",
      type: "Course",
      publication: "Jordan has no life",
      warning: null,
    });
  });

  it("leaves the publication empty instead of falling back to og:site_name", async () => {
    const result = await youtubeExtractor.extract(
      makeContext(
        makeSnapshot(PLAYLIST, {
          documentTitle: "Systems Design 2.0 - YouTube",
          meta: { "og:title": "Systems Design 2.0", "og:site_name": "YouTube" },
        }),
      ).context,
    );

    expect(result.publication).toBeNull();
    expect(result.title).toBe("Systems Design 2.0");
  });

  it("ignores a channel name collected outside a /playlist page", async () => {
    // watch?list=… without v is classified as a playlist, but any channel on a
    // watch page belongs to a video, not to the playlist.
    const url = "https://www.youtube.com/watch?list=PLsystems20";
    const result = await youtubeExtractor.extract(
      makeContext(
        makeSnapshot(url, {
          documentTitle: "Some video - YouTube",
          youtube: { liveTitle: "Some video", channelName: "Video Uploader" },
        }),
      ).context,
    );

    expect(result.type).toBe("Course");
    expect(result.publication).toBeNull();
  });

  it("leaves the publication empty when the page could not be read", async () => {
    const result = await youtubeExtractor.extract(
      makeContext(createFallbackSnapshot(PLAYLIST, "Systems Design 2.0 - YouTube")).context,
    );

    expect(result.publication).toBeNull();
    expect(result.title).toBe("Systems Design 2.0");
  });

  it("still uses the channel for a video inside a playlist", async () => {
    const url = `${watchUrl(VIDEO_ID)}&list=PLsystems20`;
    const result = await youtubeExtractor.extract(
      makeContext(
        makeSnapshot(url, {
          documentTitle: "Some video - YouTube",
          meta: { "og:title": "Some video" },
          youtube: { liveTitle: "Some video", channelName: "Video Uploader" },
        }),
      ).context,
    );

    expect(result).toMatchObject({ type: "Video", publication: "Video Uploader" });
  });
});
