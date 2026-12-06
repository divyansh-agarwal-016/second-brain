import { z } from "zod";
import {
  ErrorCode,
  type YouTubeOEmbedMetadata,
} from "@sbc/shared";

const OEMBED_ENDPOINT = "https://www.youtube.com/oembed";
const OEMBED_TIMEOUT_MS = 5_000;
const MAX_OEMBED_RESPONSE_CHARS = 100_000;
const YOUTUBE_VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

const oEmbedPayloadSchema = z.object({
  title: z.string().min(1),
  thumbnail_url: z.string().min(1).optional(),
  author_name: z.string().min(1).optional(),
  provider_name: z.string().min(1).optional(),
});

export type YouTubeOEmbedResult =
  | { ok: true; metadata: YouTubeOEmbedMetadata }
  | {
      ok: false;
      status: 400 | 502;
      code: typeof ErrorCode.VALIDATION | typeof ErrorCode.INTERNAL;
      message: string;
    };

function isDomainOrSubdomain(hostname: string, domain: string): boolean {
  return hostname === domain || hostname.endsWith(`.${domain}`);
}

/**
 * Returns a safe, canonical watch URL for a YouTube video, or null.
 *
 * This is deliberately strict: the backend then fetches a fixed YouTube
 * endpoint, so accepting an arbitrary URL here would create an SSRF path.
 */
export function parseYouTubeVideoUrl(rawUrl: string): string | null {
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    return null;
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return null;
  }

  const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
  if (hostname !== "youtu.be" && !isDomainOrSubdomain(hostname, "youtube.com")) {
    return null;
  }

  let videoId: string | null = null;

  if (hostname === "youtu.be") {
    videoId = url.pathname.split("/").filter(Boolean)[0] ?? null;
  } else if (url.pathname.replace(/\/+$/, "") === "/watch") {
    videoId = url.searchParams.get("v");
  } else {
    const pathMatch = url.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)/);
    videoId = pathMatch?.[1] ?? null;
  }

  if (!videoId || !YOUTUBE_VIDEO_ID.test(videoId)) {
    return null;
  }

  return `https://www.youtube.com/watch?v=${videoId}`;
}

export async function fetchYouTubeOEmbed(
  videoUrl: string,
): Promise<YouTubeOEmbedResult> {
  const canonicalUrl = parseYouTubeVideoUrl(videoUrl);
  if (!canonicalUrl) {
    return {
      ok: false,
      status: 400,
      code: ErrorCode.VALIDATION,
      message: "Only YouTube video URLs are supported.",
    };
  }

  const endpoint = new URL(OEMBED_ENDPOINT);
  endpoint.searchParams.set("url", canonicalUrl);
  endpoint.searchParams.set("format", "json");

  let response: Response;
  try {
    response = await fetch(endpoint, {
      headers: { accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(OEMBED_TIMEOUT_MS),
    });
  } catch {
    return {
      ok: false,
      status: 502,
      code: ErrorCode.INTERNAL,
      message: "Could not reach YouTube's metadata service.",
    };
  }

  if (!response.ok) {
    return {
      ok: false,
      status: 502,
      code: ErrorCode.INTERNAL,
      message: `YouTube's metadata service returned HTTP ${response.status}.`,
    };
  }

  let payload: unknown;
  try {
    const text = await response.text();
    if (text.length > MAX_OEMBED_RESPONSE_CHARS) {
      throw new Error("Response too large.");
    }
    payload = JSON.parse(text);
  } catch {
    return {
      ok: false,
      status: 502,
      code: ErrorCode.INTERNAL,
      message: "YouTube returned an unreadable metadata response.",
    };
  }

  const parsed = oEmbedPayloadSchema.safeParse(payload);
  if (!parsed.success) {
    return {
      ok: false,
      status: 502,
      code: ErrorCode.INTERNAL,
      message: "YouTube returned an unexpected metadata response.",
    };
  }

  return {
    ok: true,
    metadata: {
      title: parsed.data.title,
      thumbnailUrl: parsed.data.thumbnail_url ?? null,
      authorName: parsed.data.author_name ?? null,
      providerName: parsed.data.provider_name ?? null,
    },
  };
}
