import {
  youtubeOEmbedResponseSchema,
  type YouTubeOEmbedMetadata,
} from "@sbc/shared";
import { backendUrlProblem } from "../storage/backend-url";
import type { Settings } from "../storage/settings";

// Slightly longer than the backend's own 5 s YouTube timeout, so a slow
// YouTube produces the backend's error response rather than a client abort.
const OEMBED_TIMEOUT_MS = 6_000;

/**
 * Asks the user's own backend for YouTube oEmbed metadata.
 *
 * The extension never calls YouTube directly: the backend's token-protected
 * `/api/youtube/oembed` endpoint does that. Only the backend API token is
 * sent; the Notion token never leaves the backend.
 *
 * Resolves to null on any failure (no token saved, backend unreachable,
 * timeout, 4xx/5xx, or an unexpected body). Callers treat null as "no oEmbed
 * result" and keep the page's own metadata, with the extractor's stale-page
 * warning where relevant.
 */
export async function requestYouTubeOEmbed(
  settings: Settings,
  videoUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<YouTubeOEmbedMetadata | null> {
  if (!settings.apiToken || backendUrlProblem(settings.backendUrl)) {
    return null;
  }

  let endpoint: URL;
  try {
    // Same construction as /health and /api/ping in the background script.
    endpoint = new URL(`${settings.backendUrl}/api/youtube/oembed`);
  } catch {
    return null;
  }
  endpoint.searchParams.set("url", videoUrl);

  try {
    const response = await fetchImpl(endpoint.href, {
      headers: { "x-api-token": settings.apiToken },
      cache: "no-store",
      signal: AbortSignal.timeout(OEMBED_TIMEOUT_MS),
    });

    if (!response.ok) {
      return null;
    }

    const parsed = youtubeOEmbedResponseSchema.safeParse(await response.json());
    return parsed.success ? parsed.data.metadata : null;
  } catch {
    return null;
  }
}
