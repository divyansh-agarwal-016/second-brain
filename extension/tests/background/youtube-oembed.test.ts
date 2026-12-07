import { describe, expect, it, vi } from "vitest";
import { requestYouTubeOEmbed } from "../../src/background/youtube-oembed";

const VIDEO = "https://www.youtube.com/watch?v=aBcDeFgHiJ1";
const SETTINGS = { backendUrl: "http://localhost:3000", apiToken: "test-token" };

const okBody = {
  ok: true,
  metadata: {
    title: "A video",
    thumbnailUrl: "https://i.ytimg.com/vi/aBcDeFgHiJ1/hqdefault.jpg",
    authorName: "A channel",
    providerName: "YouTube",
  },
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function mockFetch(response: Response | Error) {
  return vi.fn<typeof fetch>(async () => {
    if (response instanceof Error) {
      throw response;
    }
    return response;
  });
}

describe("requestYouTubeOEmbed", () => {
  it("calls the backend endpoint with the API token and returns its metadata", async () => {
    const fetchImpl = mockFetch(jsonResponse(okBody));

    expect(await requestYouTubeOEmbed(SETTINGS, VIDEO, fetchImpl)).toEqual(okBody.metadata);

    expect(fetchImpl).toHaveBeenCalledOnce();
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe(
      "http://localhost:3000/api/youtube/oembed?url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3DaBcDeFgHiJ1",
    );
    expect(init?.headers).toEqual({ "x-api-token": "test-token" });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it("never contacts YouTube directly", async () => {
    const fetchImpl = mockFetch(jsonResponse(okBody));
    await requestYouTubeOEmbed(SETTINGS, VIDEO, fetchImpl);

    const [url] = fetchImpl.mock.calls[0]!;
    expect(new URL(String(url)).origin).toBe("http://localhost:3000");
  });

  it("keeps a path prefix in the backend URL", async () => {
    const fetchImpl = mockFetch(jsonResponse(okBody));
    await requestYouTubeOEmbed(
      { backendUrl: "https://api.example.com/sbc", apiToken: "t" },
      VIDEO,
      fetchImpl,
    );

    expect(String(fetchImpl.mock.calls[0]![0])).toMatch(
      /^https:\/\/api\.example\.com\/sbc\/api\/youtube\/oembed\?url=/,
    );
  });

  it("does not make a request without a saved API token", async () => {
    const fetchImpl = mockFetch(jsonResponse(okBody));

    expect(
      await requestYouTubeOEmbed({ ...SETTINGS, apiToken: "" }, VIDEO, fetchImpl),
    ).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("returns null for an invalid backend URL", async () => {
    const fetchImpl = mockFetch(jsonResponse(okBody));

    expect(
      await requestYouTubeOEmbed({ ...SETTINGS, backendUrl: "not a url" }, VIDEO, fetchImpl),
    ).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it.each([
    [400, { ok: false, error: { code: "VALIDATION", message: "Only YouTube video URLs are supported." } }],
    [401, { ok: false, error: { code: "UNAUTHORIZED", message: "Missing or invalid API token." } }],
    [429, { ok: false, error: { code: "RATE_LIMITED", message: "Too many requests." } }],
    [502, { ok: false, error: { code: "INTERNAL", message: "Could not reach YouTube's metadata service." } }],
  ])("returns null when the backend answers HTTP %i", async (status, body) => {
    expect(
      await requestYouTubeOEmbed(SETTINGS, VIDEO, mockFetch(jsonResponse(body, status))),
    ).toBeNull();
  });

  it("returns null when the backend is unreachable", async () => {
    expect(
      await requestYouTubeOEmbed(SETTINGS, VIDEO, mockFetch(new TypeError("Failed to fetch"))),
    ).toBeNull();
  });

  it("returns null when the request times out", async () => {
    const timeout = new DOMException("The operation timed out.", "TimeoutError");
    expect(await requestYouTubeOEmbed(SETTINGS, VIDEO, mockFetch(timeout))).toBeNull();
  });

  it("returns null for a non-JSON body", async () => {
    const response = new Response("<html>proxy error</html>", { status: 200 });
    expect(await requestYouTubeOEmbed(SETTINGS, VIDEO, mockFetch(response))).toBeNull();
  });

  it("returns null for a body that does not match the shared contract", async () => {
    expect(
      await requestYouTubeOEmbed(
        SETTINGS,
        VIDEO,
        mockFetch(jsonResponse({ ok: true, metadata: { title: "" } })),
      ),
    ).toBeNull();
  });
});

describe("requestYouTubeOEmbed and insecure backend URLs", () => {
  it("does not send the token over plain http to another computer", async () => {
    const fetchImpl = mockFetch(jsonResponse(okBody));

    expect(
      await requestYouTubeOEmbed({ backendUrl: "http://api.example.com", apiToken: "t" }, VIDEO, fetchImpl),
    ).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
