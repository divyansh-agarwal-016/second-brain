import type { JsonLdSummary, PageSnapshot } from "./types";

/**
 * Runs inside the active tab via `browser.scripting.executeScript`.
 *
 * Browsers serialise this function and evaluate it without the bundle's module
 * scope, so every helper and constant must live inside the function body. Do
 * not reference imports or module-level values from here.
 */
export function collectPageSnapshot(): PageSnapshot {
  const wantedMeta = [
    "og:title",
    "og:description",
    "og:image",
    "og:image:url",
    "og:image:secure_url",
    "og:url",
    "og:site_name",
    "og:type",
    "twitter:title",
    "twitter:description",
    "twitter:image",
    "twitter:image:src",
    "twitter:site",
    "twitter:creator",
    "description",
    "application-name",
    "author",
    "article:author",
    "title",
    "citation_title",
    "citation_author",
    "citation_publication_date",
  ];

  const resolveUrl = (value: string | null): string | null => {
    if (!value || !value.trim()) {
      return null;
    }

    try {
      return new URL(value.trim(), location.href).href;
    } catch {
      return null;
    }
  };

  const meta: Record<string, string> = {};

  try {
    for (const element of Array.from(document.querySelectorAll("meta"))) {
      const key = (
        element.getAttribute("property") ||
        element.getAttribute("name") ||
        element.getAttribute("itemprop") ||
        ""
      )
        .trim()
        .toLowerCase();
      const content = element.getAttribute("content");

      if (
        key &&
        content &&
        wantedMeta.includes(key) &&
        !(key in meta)
      ) {
        meta[key] = content.trim();
      }
    }
  } catch {
    // A page with an unusual DOM should still fall back to tab metadata.
  }

  const jsonLd: JsonLdSummary = {
    types: [],
    headline: null,
    name: null,
    description: null,
    image: null,
    url: null,
    publisher: null,
  };

  const readString = (value: unknown): string | null => {
    return typeof value === "string" && value.trim() ? value.trim() : null;
  };

  const readImage = (value: unknown): string | null => {
    if (typeof value === "string") {
      return value.trim() || null;
    }

    if (Array.isArray(value)) {
      for (const item of value) {
        const found = readImage(item);
        if (found) {
          return found;
        }
      }
      return null;
    }

    if (value && typeof value === "object") {
      const record = value as Record<string, unknown>;
      for (const key of ["url", "contentUrl", "@id"]) {
        const found = readString(record[key]);
        if (found) {
          return found;
        }
      }
    }

    return null;
  };

  const seenNodes = new Set<object>();

  const visitJsonLd = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const item of value) {
        visitJsonLd(item);
      }
      return;
    }

    if (!value || typeof value !== "object" || seenNodes.has(value)) {
      return;
    }
    seenNodes.add(value);

    const record = value as Record<string, unknown>;
    visitJsonLd(record["@graph"]);

    const type = record["@type"];
    if (typeof type === "string") {
      jsonLd.types.push(type);
    } else if (Array.isArray(type)) {
      for (const item of type) {
        if (typeof item === "string") {
          jsonLd.types.push(item);
        }
      }
    }

    if (!jsonLd.headline) {
      jsonLd.headline = readString(record["headline"]);
    }
    if (!jsonLd.name) {
      jsonLd.name = readString(record["name"]);
    }
    if (!jsonLd.description) {
      jsonLd.description = readString(record["description"]);
    }
    if (!jsonLd.image) {
      jsonLd.image = readImage(record["image"]);
    }
    if (!jsonLd.url) {
      jsonLd.url = readString(record["url"]);
    }

    const publisher = record["publisher"];
    if (!jsonLd.publisher && publisher && typeof publisher === "object") {
      jsonLd.publisher = readString(
        (publisher as Record<string, unknown>)["name"],
      );
    }
  };

  try {
    const scripts = Array.from(
      document.querySelectorAll('script[type="application/ld+json"]'),
    ).slice(0, 20);

    for (const script of scripts) {
      const raw = script.textContent?.trim();
      if (!raw || raw.length > 200_000) {
        continue;
      }

      try {
        visitJsonLd(JSON.parse(raw));
      } catch {
        // Ignore malformed structured data; another source may still work.
      }
    }
  } catch {
    // Ignore pages whose structured data cannot be read.
  }

  jsonLd.types = Array.from(new Set(jsonLd.types));

  const textOf = (selector: string): string | null => {
    try {
      const element = document.querySelector(selector);
      const text = element?.textContent?.replace(/\s+/g, " ").trim();
      return text ? text.slice(0, 1_000) : null;
    } catch {
      return null;
    }
  };

  const attrOf = (selector: string, attribute: string): string | null => {
    try {
      const element = document.querySelector(selector);
      const value = element?.getAttribute(attribute);
      return value ? value.trim() : null;
    } catch {
      return null;
    }
  };

  const firstTextOf = (selectors: string[]): string | null => {
    for (const selector of selectors) {
      const text = textOf(selector);
      if (text) {
        return text;
      }
    }
    return null;
  };

  const firstUrlOf = (
    selectors: Array<[selector: string, attribute: string]>,
  ): string | null => {
    for (const [selector, attribute] of selectors) {
      const value = resolveUrl(attrOf(selector, attribute));
      if (value) {
        return value;
      }
    }
    return null;
  };

  const canonicalElement = document.querySelector('link[rel="canonical"]');
  const canonicalUrl = resolveUrl(canonicalElement?.getAttribute("href") ?? null);

  const microdata = {
    headline: textOf('[itemprop="headline"]'),
    description: textOf('[itemprop="description"]'),
    image: resolveUrl(
      attrOf('[itemprop="image"]', "src") ??
        attrOf('[itemprop="image"]', "content"),
    ),
    url: resolveUrl(
      attrOf('[itemprop="url"]', "href") ??
        attrOf('[itemprop="url"]', "content"),
    ),
  };

  const youtube = {
    liveTitle: firstTextOf([
      "ytd-watch-metadata h1 yt-formatted-string",
      "ytd-watch-metadata #title",
      "ytd-reel-video-renderer[is-active] #title",
      "ytd-reel-video-renderer[is-active] h2",
      "#shorts-container ytd-reel-video-renderer[is-active] #title",
      "ytd-shorts ytd-reel-video-renderer[is-active] #title",
      "ytd-playlist-header-renderer #title",
      "ytd-playlist-header-renderer h1",
      "ytmusic-player-bar .title",
      "ytmusic-responsive-header-renderer h1",
    ]),
    channelName: firstTextOf([
      "ytd-watch-metadata #owner #channel-name a",
      "#owner #channel-name a",
      "ytd-video-owner-renderer #channel-name a",
      "ytd-channel-name a",
      "ytmusic-player-bar .subtitle",
    ]),
    playlistThumbnailUrl: firstUrlOf([
      ["ytd-playlist-header-renderer img", "src"],
      ["ytd-playlist-video-thumbnail-renderer img", "src"],
      ["ytd-playlist-panel-video-renderer img", "src"],
      ["ytmusic-playlist-header-renderer img", "src"],
    ]),
    hasPodcastMarker: Boolean(
      document.querySelector(
        'ytd-podcast-metadata-renderer, ytd-podcast-thumbnail-overlay-renderer, [page-subtype="podcasts"], ytd-browse[page-subtype="podcasts"], ytd-playlist-header-renderer [is-podcast], ytmusic-playlist-header-renderer [is-podcast]',
      ),
    ),
  };

  return {
    url: location.href,
    documentTitle: document.title,
    meta,
    canonicalUrl,
    jsonLd,
    microdata,
    youtube,
  };
}
