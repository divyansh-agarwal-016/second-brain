import { afterEach, describe, expect, it, vi } from "vitest";
import { collectPageSnapshot } from "../../src/extractors/collect-page-snapshot";
import { parsePageSnapshot } from "../../src/extractors/validate-snapshot";
import { youtubeExtractor } from "../../src/extractors/youtube";
import { makeContext } from "../fixtures/snapshots";

/**
 * Runs the real in-page collector against a small fake DOM (there is no DOM
 * library in this project). Each fake element lists the simple selectors it
 * matches; a comma-separated selector list matches if any entry does.
 *
 * Only the YouTube-specific reads are exercised here: the fake document has no
 * meta tags, JSON-LD or microdata.
 */

interface FakeSpec {
  matches?: string[];
  text?: string;
  visible?: boolean;
  /** Leave out checkVisibility() to exercise the getClientRects() fallback. */
  legacy?: boolean;
  children?: FakeSpec[];
}

interface FakeElement {
  textContent: string;
  getAttribute(name: string): string | null;
  hasAttribute(name: string): boolean;
  getClientRects(): { length: number };
  checkVisibility?: () => boolean;
  querySelector(selector: string): FakeElement | null;
  querySelectorAll(selector: string): FakeElement[];
}

function textOf(spec: FakeSpec): string {
  return (spec.text ?? "") + (spec.children ?? []).map(textOf).join(" ");
}

function build(specs: FakeSpec[], parentVisible = true): Array<[FakeSpec, FakeElement]> {
  return specs.flatMap((spec) => {
    const visible = parentVisible && spec.visible !== false;
    const children = build(spec.children ?? [], visible);
    const select = (selector: string) => {
      const parts = selector.split(",").map((part) => part.trim());
      return children
        .filter(([child]) => child.matches?.some((match) => parts.includes(match)))
        .map(([, element]) => element);
    };
    const element: FakeElement = {
      textContent: textOf(spec),
      getAttribute: () => null,
      hasAttribute: () => false,
      getClientRects: () => ({ length: visible ? 1 : 0 }),
      querySelector: (selector) => select(selector)[0] ?? null,
      querySelectorAll: select,
      ...(spec.legacy ? {} : { checkVisibility: () => visible }),
    };
    return [[spec, element] as [FakeSpec, FakeElement], ...children];
  });
}

function collectFrom(url: string, title: string, body: FakeSpec[]) {
  const root = build([{ children: body }])[0]![1];
  vi.stubGlobal("location", { href: url, pathname: new URL(url).pathname });
  vi.stubGlobal("document", {
    title,
    querySelector: root.querySelector,
    querySelectorAll: root.querySelectorAll,
  });
  return collectPageSnapshot();
}

afterEach(() => {
  vi.unstubAllGlobals();
});

const PLAYLIST_URL = "https://www.youtube.com/playlist?list=PLsystems20";
const PLAYLIST_TITLE = "Systems Design 2.0 - YouTube";

/** The watch page YouTube keeps in the DOM behind the miniplayer. */
const hiddenWatchPage: FakeSpec = {
  matches: ["ytd-watch-flexy"],
  visible: false,
  children: [
    {
      matches: ["ytd-watch-metadata h1 yt-formatted-string", "ytd-watch-metadata #title"],
      text: "I Trained an Open Source Model in 30 Minutes",
    },
    {
      matches: [
        "ytd-watch-metadata #owner #channel-name a",
        "#owner #channel-name a",
        "ytd-video-owner-renderer #channel-name a",
        "ytd-channel-name a",
      ],
      text: "Harkirat Singh",
    },
  ],
};

/** A visible playlist entry, showing the video's uploader. */
const playlistEntry: FakeSpec = {
  matches: ["ytd-playlist-video-renderer"],
  children: [
    { matches: ["ytd-channel-name a"], text: "Video Uploader" },
  ],
};

function playlistHeader(owner: FakeSpec | null, title = "Systems Design 2.0", visible = true): FakeSpec {
  return {
    matches: ["yt-page-header-view-model"],
    visible,
    children: [
      { matches: ["h1"], text: title },
      ...(owner ? [owner] : []),
    ],
  };
}

const ownerLink = (text: string): FakeSpec => ({ matches: ['a[href^="/@"]'], text });

describe("collectPageSnapshot: YouTube playlist pages", () => {
  it("reads the playlist owner and title from the visible header, not the hidden watch page", () => {
    const snapshot = collectFrom(PLAYLIST_URL, PLAYLIST_TITLE, [
      hiddenWatchPage,
      playlistHeader(ownerLink("Jordan has no life")),
      playlistEntry,
    ]);

    expect(snapshot.youtube.liveTitle).toBe("Systems Design 2.0");
    expect(snapshot.youtube.channelName).toBe("Jordan has no life");
  });

  it("produces correct metadata end to end, with no stale-page warning", async () => {
    const snapshot = parsePageSnapshot(
      collectFrom(PLAYLIST_URL, PLAYLIST_TITLE, [
        hiddenWatchPage,
        playlistHeader(ownerLink("Jordan has no life")),
        playlistEntry,
      ]),
    );
    expect(snapshot).not.toBeNull();

    const result = await youtubeExtractor.extract(makeContext(snapshot!).context);

    expect(result).toMatchObject({
      title: "Systems Design 2.0",
      type: "Course",
      publication: "Jordan has no life",
      warning: null,
    });
  });

  it("strips a leading 'by' from the owner text", () => {
    const snapshot = collectFrom(PLAYLIST_URL, PLAYLIST_TITLE, [
      playlistHeader(ownerLink("by Jordan has no life")),
    ]);

    expect(snapshot.youtube.channelName).toBe("Jordan has no life");
  });

  it("recognises channel links by /channel/ path", () => {
    const snapshot = collectFrom(PLAYLIST_URL, PLAYLIST_TITLE, [
      playlistHeader({ matches: ['a[href*="/channel/"]'], text: "Systems Lab" }),
    ]);

    expect(snapshot.youtube.channelName).toBe("Systems Lab");
  });

  it("ignores a hidden header left over from a previously visited playlist", () => {
    const snapshot = collectFrom(PLAYLIST_URL, PLAYLIST_TITLE, [
      playlistHeader(ownerLink("Previous Owner"), "Previous Playlist", false),
      playlistHeader(ownerLink("Jordan has no life")),
    ]);

    expect(snapshot.youtube.liveTitle).toBe("Systems Design 2.0");
    expect(snapshot.youtube.channelName).toBe("Jordan has no life");
  });

  it("ignores a hidden owner link inside the visible header", () => {
    const snapshot = collectFrom(PLAYLIST_URL, PLAYLIST_TITLE, [
      playlistHeader({ ...ownerLink("Hidden Name"), visible: false }),
    ]);

    expect(snapshot.youtube.channelName).toBeNull();
  });

  it("returns no owner when the header has no channel link, and no publication follows", async () => {
    const snapshot = collectFrom(PLAYLIST_URL, PLAYLIST_TITLE, [
      hiddenWatchPage,
      playlistHeader(null),
      playlistEntry,
    ]);

    expect(snapshot.youtube.channelName).toBeNull();
    const result = await youtubeExtractor.extract(makeContext(snapshot).context);
    expect(result.publication).toBeNull();
    expect(result.warning).toBeNull();
  });

  it("reads nothing from the watch page when no playlist header is found", () => {
    const snapshot = collectFrom(PLAYLIST_URL, PLAYLIST_TITLE, [hiddenWatchPage, playlistEntry]);

    expect(snapshot.youtube.liveTitle).toBeNull();
    expect(snapshot.youtube.channelName).toBeNull();
  });

  it("uses getClientRects() where checkVisibility() is unavailable", () => {
    const snapshot = collectFrom(PLAYLIST_URL, PLAYLIST_TITLE, [
      { ...playlistHeader(ownerLink("Old Owner"), "Old", false), legacy: true },
      { ...playlistHeader({ ...ownerLink("Jordan has no life"), legacy: true }), legacy: true },
    ]);

    expect(snapshot.youtube.channelName).toBe("Jordan has no life");
  });
});

describe("collectPageSnapshot: YouTube video pages (unchanged)", () => {
  it("still reads the watch page's title and channel", () => {
    const snapshot = collectFrom(
      "https://www.youtube.com/watch?v=aBcDeFgHiJ1",
      "I Trained an Open Source Model in 30 Minutes - YouTube",
      [{ ...hiddenWatchPage, visible: true }],
    );

    expect(snapshot.youtube.liveTitle).toBe("I Trained an Open Source Model in 30 Minutes");
    expect(snapshot.youtube.channelName).toBe("Harkirat Singh");
  });

  it("does not use the playlist header on a video inside a playlist", () => {
    const snapshot = collectFrom(
      "https://www.youtube.com/watch?v=aBcDeFgHiJ1&list=PLsystems20",
      "Some video - YouTube",
      [
        {
          matches: ["ytd-watch-flexy"],
          children: [
            { matches: ["ytd-watch-metadata h1 yt-formatted-string"], text: "Some video" },
            { matches: ["ytd-watch-metadata #owner #channel-name a"], text: "Video Uploader" },
          ],
        },
        playlistHeader(ownerLink("Playlist Owner")),
      ],
    );

    expect(snapshot.youtube.liveTitle).toBe("Some video");
    expect(snapshot.youtube.channelName).toBe("Video Uploader");
  });
});
