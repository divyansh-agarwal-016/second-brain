import { describe, expect, it } from "vitest";
import {
  isYouTubeUrl,
  parseYouTubeUrl,
  youtubeThumbnailUrl,
} from "../../src/extractors/youtube-url";

const VIDEO_ID = "aBcDeFgHiJ1";
const parse = (url: string) => parseYouTubeUrl(new URL(url));

describe("parseYouTubeUrl: videos", () => {
  it.each([
    `https://www.youtube.com/watch?v=${VIDEO_ID}`,
    `https://youtube.com/watch?v=${VIDEO_ID}`,
    `https://m.youtube.com/watch?v=${VIDEO_ID}`,
    `https://music.youtube.com/watch?v=${VIDEO_ID}`,
    `https://www.youtube.com/watch/?v=${VIDEO_ID}`,
  ])("classifies %s as a video", (url) => {
    expect(parse(url)).toEqual({
      kind: "video",
      videoId: VIDEO_ID,
      playlistId: null,
    });
  });

  it("classifies a watch URL with both v and list as a video in a playlist", () => {
    expect(
      parse(`https://www.youtube.com/watch?v=${VIDEO_ID}&list=PLcourse123&index=2`),
    ).toEqual({ kind: "video", videoId: VIDEO_ID, playlistId: "PLcourse123" });
  });

  it("classifies a watch URL with list before v as a video", () => {
    expect(
      parse(`https://www.youtube.com/watch?list=PLcourse123&v=${VIDEO_ID}`),
    ).toMatchObject({ kind: "video", videoId: VIDEO_ID });
  });

  it.each([
    [`https://www.youtube.com/embed/${VIDEO_ID}`],
    [`https://www.youtube.com/live/${VIDEO_ID}`],
  ])("classifies %s as a video", (url) => {
    expect(parse(url)).toMatchObject({ kind: "video", videoId: VIDEO_ID });
  });
});

describe("parseYouTubeUrl: youtu.be", () => {
  it("classifies a youtu.be short link as a video", () => {
    expect(parse(`https://youtu.be/${VIDEO_ID}`)).toEqual({
      kind: "video",
      videoId: VIDEO_ID,
      playlistId: null,
    });
  });

  it("ignores the si share parameter", () => {
    expect(parse(`https://youtu.be/${VIDEO_ID}?si=share123`)).toMatchObject({
      kind: "video",
      videoId: VIDEO_ID,
    });
  });

  it("keeps a playlist id on a youtu.be link", () => {
    expect(parse(`https://youtu.be/${VIDEO_ID}?list=PLcourse123`)).toEqual({
      kind: "video",
      videoId: VIDEO_ID,
      playlistId: "PLcourse123",
    });
  });

  it("does not classify a youtu.be link without a valid video id as a video", () => {
    expect(parse("https://youtu.be/").kind).not.toBe("video");
    expect(parse("https://youtu.be/not-an-id").kind).not.toBe("video");
  });

  it("returns no ids at all for an invalid youtu.be link", () => {
    expect(parse("https://youtu.be/")).toEqual({
      kind: "other",
      videoId: null,
      playlistId: null,
    });
    expect(parse("https://youtu.be/?list=PLcourse123")).toEqual({
      kind: "other",
      videoId: null,
      playlistId: null,
    });
  });
});

describe("parseYouTubeUrl: Shorts", () => {
  it("classifies /shorts/ID as Shorts", () => {
    expect(parse(`https://www.youtube.com/shorts/${VIDEO_ID}`)).toEqual({
      kind: "shorts",
      videoId: VIDEO_ID,
      playlistId: null,
    });
  });

  it("accepts a trailing path segment and the si parameter", () => {
    expect(
      parse(`https://www.youtube.com/shorts/${VIDEO_ID}/?si=share`),
    ).toMatchObject({ kind: "shorts", videoId: VIDEO_ID });
  });

  it("does not expose an invalid Shorts id", () => {
    expect(parse("https://www.youtube.com/shorts/abc").videoId).toBeNull();
  });
});

describe("parseYouTubeUrl: playlists", () => {
  it("classifies /playlist?list= as a playlist", () => {
    expect(parse("https://www.youtube.com/playlist?list=PLcourse123")).toEqual({
      kind: "playlist",
      videoId: null,
      playlistId: "PLcourse123",
    });
  });

  it("classifies a watch URL with only list as a playlist", () => {
    expect(parse("https://www.youtube.com/watch?list=PLcourse123")).toEqual({
      kind: "playlist",
      videoId: null,
      playlistId: "PLcourse123",
    });
  });

  it("classifies a YouTube Music playlist", () => {
    expect(
      parse("https://music.youtube.com/playlist?list=OLAK5uy_abc123"),
    ).toMatchObject({ kind: "playlist", playlistId: "OLAK5uy_abc123" });
  });

  it("does not treat /playlist without list as a playlist", () => {
    expect(parse("https://www.youtube.com/playlist").kind).toBe("other");
  });

  it("rejects a playlist id with unsafe characters", () => {
    expect(parse("https://www.youtube.com/playlist?list=PL%3Cscript%3E")).toEqual({
      kind: "other",
      videoId: null,
      playlistId: null,
    });
  });
});

describe("parseYouTubeUrl: podcasts and other pages", () => {
  it("classifies the podcasts hub", () => {
    expect(parse("https://www.youtube.com/podcasts").kind).toBe("podcast");
  });

  it.each([
    "https://www.youtube.com/",
    "https://www.youtube.com/@somechannel",
    "https://www.youtube.com/results?search_query=notion",
    "https://www.youtube.com/feed/subscriptions",
    "https://www.youtube.com/watch",
    "https://www.youtube.com/watch?v=tooShort",
  ])("classifies %s as other", (url) => {
    expect(parse(url)).toEqual({ kind: "other", videoId: null, playlistId: null });
  });

  it.each([
    `https://notyoutube.com/watch?v=${VIDEO_ID}`,
    `https://youtube.com.evil.test/watch?v=${VIDEO_ID}`,
    `https://youtube.co/watch?v=${VIDEO_ID}`,
    `https://example.com/watch?v=${VIDEO_ID}`,
  ])("does not parse lookalike host %s", (url) => {
    expect(parse(url)).toEqual({ kind: "other", videoId: null, playlistId: null });
  });
});

describe("isYouTubeUrl", () => {
  it.each([
    ["https://www.youtube.com/", true],
    ["https://m.youtube.com/", true],
    ["https://youtu.be/x", true],
    ["https://YOUTUBE.com./watch", true],
    ["https://notyoutube.com/", false],
    ["https://youtube.com.evil.test/", false],
  ])("%s -> %s", (url, expected) => {
    expect(isYouTubeUrl(new URL(url))).toBe(expected);
  });
});

describe("youtubeThumbnailUrl", () => {
  it("builds the hqdefault thumbnail URL", () => {
    expect(youtubeThumbnailUrl(VIDEO_ID)).toBe(
      `https://i.ytimg.com/vi/${VIDEO_ID}/hqdefault.jpg`,
    );
  });
});
