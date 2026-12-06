import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { youtubeOEmbedResponseSchema } from "@sbc/shared";
import { createApp } from "../src/app";
import { parseYouTubeVideoUrl } from "../src/services/youtube-oembed";

/**
 * Route tests for GET /api/youtube/oembed. `fetch` is stubbed, so no request
 * leaves the machine; Supertest itself uses Node's http module, not fetch.
 */

const TOKEN = "test-token";
const app = createApp({ apiToken: TOKEN });
const VIDEO_ID = "dQw4w9WgXcQ";
const CANONICAL = `https://www.youtube.com/watch?v=${VIDEO_ID}`;

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  fetchMock.mockReset().mockRejectedValue(new Error("Unexpected network call"));
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function oembed(url: string | undefined, token: string | null = TOKEN) {
  const req = request(app).get("/api/youtube/oembed");
  if (url !== undefined) req.query({ url });
  if (token !== null) req.set("x-api-token", token);
  return req;
}

function upstream(body: unknown, status = 200) {
  fetchMock.mockResolvedValue(
    new Response(typeof body === "string" ? body : JSON.stringify(body), { status }),
  );
}

const YOUTUBE_PAYLOAD = {
  title: "Never Gonna Give You Up",
  author_name: "Rick Astley",
  provider_name: "YouTube",
  thumbnail_url: `https://i.ytimg.com/vi/${VIDEO_ID}/hqdefault.jpg`,
  html: "<iframe></iframe>",
};

describe("GET /api/youtube/oembed: authentication", () => {
  it("rejects a missing token before contacting YouTube", async () => {
    const response = await oembed(CANONICAL, null);

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("UNAUTHORIZED");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects a wrong token before contacting YouTube", async () => {
    const response = await oembed(CANONICAL, "wrong-token");

    expect(response.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("GET /api/youtube/oembed: success", () => {
  it("returns normalised metadata matching the shared schema", async () => {
    upstream(YOUTUBE_PAYLOAD);

    const response = await oembed(CANONICAL);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      ok: true,
      metadata: {
        title: "Never Gonna Give You Up",
        thumbnailUrl: `https://i.ytimg.com/vi/${VIDEO_ID}/hqdefault.jpg`,
        authorName: "Rick Astley",
        providerName: "YouTube",
      },
    });
    expect(youtubeOEmbedResponseSchema.safeParse(response.body).success).toBe(true);
  });

  it("calls only YouTube's fixed oEmbed endpoint, refusing redirects, with a timeout", async () => {
    upstream(YOUTUBE_PAYLOAD);

    await oembed(`${CANONICAL}&list=PL123&t=42s&utm_source=x`);

    expect(fetchMock).toHaveBeenCalledOnce();
    const [target, init] = fetchMock.mock.calls[0]!;
    const url = new URL(String(target));
    expect(url.origin + url.pathname).toBe("https://www.youtube.com/oembed");
    expect(url.searchParams.get("url")).toBe(CANONICAL);
    expect(url.searchParams.get("format")).toBe("json");
    expect(init?.redirect).toBe("error");
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it.each([
    `https://youtu.be/${VIDEO_ID}?si=abc`,
    `https://m.youtube.com/watch?v=${VIDEO_ID}`,
    `https://www.youtube.com/embed/${VIDEO_ID}`,
    `https://www.youtube.com/live/${VIDEO_ID}`,
    `https://www.youtube.com./watch?v=${VIDEO_ID}`,
  ])("canonicalises %s before fetching", async (input) => {
    upstream(YOUTUBE_PAYLOAD);

    const response = await oembed(input);

    expect(response.status).toBe(200);
    const target = new URL(String(fetchMock.mock.calls[0]![0]));
    expect(target.searchParams.get("url")).toBe(CANONICAL);
  });

  it("returns null for optional fields YouTube omits", async () => {
    upstream({ title: "Only a title" });

    const response = await oembed(CANONICAL);

    expect(response.status).toBe(200);
    expect(response.body.metadata).toEqual({
      title: "Only a title",
      thumbnailUrl: null,
      authorName: null,
      providerName: null,
    });
  });
});

describe("GET /api/youtube/oembed: rejected input (no outbound request)", () => {
  it("requires the url parameter", async () => {
    const response = await oembed(undefined);

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      ok: false,
      error: { code: "VALIDATION", message: "The url query parameter is required." },
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects a blank url parameter", async () => {
    const response = await oembed("   ");

    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects a repeated url parameter", async () => {
    const response = await request(app)
      .get(`/api/youtube/oembed?url=${encodeURIComponent(CANONICAL)}&url=${encodeURIComponent(CANONICAL)}`)
      .set("x-api-token", TOKEN);

    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ["an internal address", "http://169.254.169.254/latest/meta-data"],
    ["localhost", "http://localhost:3000/watch?v=dQw4w9WgXcQ"],
    ["a look-alike host", `https://youtube.com.evil.example/watch?v=${VIDEO_ID}`],
    ["a host ending in youtube.com", `https://notyoutube.com/watch?v=${VIDEO_ID}`],
    ["a non-http scheme", `javascript://www.youtube.com/watch?v=${VIDEO_ID}`],
    ["a playlist", "https://www.youtube.com/playlist?list=PL1234567890"],
    ["a channel page", "https://www.youtube.com/@somechannel"],
    ["a malformed video id", "https://www.youtube.com/watch?v=short"],
    ["a video id with bad characters", "https://www.youtube.com/watch?v=dQw4w9WgX%2F"],
    ["not a URL", "not a url"],
  ])("rejects %s", async (_label, input) => {
    const response = await oembed(input);

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      ok: false,
      error: { code: "VALIDATION", message: "Only YouTube video URLs are supported." },
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("GET /api/youtube/oembed: upstream failures", () => {
  async function expectBadGateway(message: string) {
    const response = await oembed(CANONICAL);

    expect(response.status).toBe(502);
    expect(response.body).toEqual({ ok: false, error: { code: "INTERNAL", message } });
  }

  it("maps a network failure to 502", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));
    await expectBadGateway("Could not reach YouTube's metadata service.");
  });

  it("maps a non-2xx YouTube response to 502", async () => {
    upstream("Not Found", 404);
    await expectBadGateway("YouTube's metadata service returned HTTP 404.");
  });

  it("maps invalid JSON to 502", async () => {
    upstream("<html>not json</html>");
    await expectBadGateway("YouTube returned an unreadable metadata response.");
  });

  it("maps an oversized response to 502", async () => {
    upstream(JSON.stringify({ title: "x".repeat(100_001) }));
    await expectBadGateway("YouTube returned an unreadable metadata response.");
  });

  it.each([
    ["a missing title", { author_name: "Someone" }],
    ["an empty title", { title: "" }],
    ["a non-object body", ["title"]],
  ])("maps a payload with %s to 502", async (_label, body) => {
    upstream(body);
    await expectBadGateway("YouTube returned an unexpected metadata response.");
  });
});

describe("parseYouTubeVideoUrl", () => {
  it("returns a canonical watch URL that drops every other parameter", () => {
    expect(parseYouTubeVideoUrl(` https://www.youtube.com/watch/?v=${VIDEO_ID}&feature=share `)).toBe(
      CANONICAL,
    );
  });

  it("rejects youtu.be without an id", () => {
    expect(parseYouTubeVideoUrl("https://youtu.be/")).toBeNull();
  });
});
