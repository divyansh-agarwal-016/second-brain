import type { PageSnapshot, StructuredNode } from "./types";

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

  const maxNodes = 50;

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

  const readName = (value: unknown): string | null => {
    if (Array.isArray(value)) {
      return value.length > 0 ? readName(value[0]) : null;
    }
    if (value && typeof value === "object") {
      return readString((value as Record<string, unknown>)["name"]);
    }
    return readString(value);
  };

  // Each typed JSON-LD object becomes its own node. Fields are never merged
  // across nodes, so a WebSite or Organization node cannot leak its name, URL
  // or description into the article. Nested objects such as `author` or
  // `publisher` are read as properties, not collected as nodes.
  const jsonLd: StructuredNode[] = [];
  const seenNodes = new Set<object>();

  const visitJsonLd = (value: unknown, depth: number): void => {
    if (depth > 4 || jsonLd.length >= maxNodes) {
      return;
    }

    if (Array.isArray(value)) {
      for (const item of value) {
        visitJsonLd(item, depth + 1);
      }
      return;
    }

    if (!value || typeof value !== "object" || seenNodes.has(value)) {
      return;
    }
    seenNodes.add(value);

    const record = value as Record<string, unknown>;
    const rawTypes = Array.isArray(record["@type"])
      ? record["@type"]
      : [record["@type"]];
    const types = rawTypes
      .map((type) => readString(type))
      .filter((type): type is string => Boolean(type));

    if (types.length > 0) {
      jsonLd.push({
        types,
        headline: readString(record["headline"]),
        name: readString(record["name"]),
        description: readString(record["description"]),
        image: resolveUrl(
          readImage(record["image"]) ?? readImage(record["thumbnailUrl"]),
        ),
        url: resolveUrl(readString(record["url"])),
        publisher: readName(record["publisher"]),
      });
    }

    visitJsonLd(record["@graph"], depth + 1);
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
        visitJsonLd(JSON.parse(raw), 0);
      } catch {
        // Ignore malformed structured data; another source may still work.
      }
    }
  } catch {
    // Ignore pages whose structured data cannot be read.
  }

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

  // Each `[itemscope][itemtype]` becomes its own item, holding only the
  // properties it owns. A property inside a nested item (for example the
  // `url` of an author Person) belongs to that nested item, never its parent.
  const microdata: StructuredNode[] = [];

  const owningScope = (element: Element): Element | null => {
    const start = element.hasAttribute("itemscope")
      ? element.parentElement
      : element;
    return start?.closest("[itemscope]") ?? null;
  };

  const propertyValue = (element: Element): string | null => {
    const content = element.getAttribute("content");
    if (content !== null) {
      return content.trim() || null;
    }

    const tag = element.tagName.toLowerCase();
    if (tag === "a" || tag === "link" || tag === "area") {
      return resolveUrl(element.getAttribute("href"));
    }
    if (["img", "source", "video", "audio", "iframe", "embed"].includes(tag)) {
      return resolveUrl(element.getAttribute("src"));
    }
    if (tag === "meta") {
      return null;
    }

    const text = element.textContent?.replace(/\s+/g, " ").trim();
    return text ? text.slice(0, 1_000) : null;
  };

  try {
    const scopes = Array.from(
      document.querySelectorAll("[itemscope][itemtype]"),
    ).slice(0, maxNodes);

    for (const scope of scopes) {
      const item: StructuredNode = {
        types: (scope.getAttribute("itemtype") ?? "")
          .split(/\s+/)
          .filter(Boolean),
        headline: null,
        name: null,
        description: null,
        image: null,
        url: null,
        publisher: null,
      };

      for (const property of Array.from(scope.querySelectorAll("[itemprop]"))) {
        if (owningScope(property) !== scope) {
          continue;
        }

        const names = (property.getAttribute("itemprop") ?? "")
          .split(/\s+/)
          .filter(Boolean);

        if (property.hasAttribute("itemscope")) {
          // A nested item. Only its name is useful, and only as publisher.
          if (names.includes("publisher") && !item.publisher) {
            const nameElement = property.querySelector('[itemprop~="name"]');
            item.publisher = nameElement ? propertyValue(nameElement) : null;
          }
          continue;
        }

        for (const name of names) {
          if (name === "headline" && !item.headline) {
            item.headline = propertyValue(property);
          } else if (name === "name" && !item.name) {
            item.name = propertyValue(property);
          } else if (name === "description" && !item.description) {
            item.description = propertyValue(property);
          } else if (name === "image" && !item.image) {
            item.image = resolveUrl(propertyValue(property));
          } else if (name === "url" && !item.url) {
            item.url = resolveUrl(propertyValue(property));
          }
        }
      }

      microdata.push(item);
    }
  } catch {
    // Ignore pages whose microdata cannot be read.
  }

  // A rendered element, as opposed to one YouTube keeps hidden in the DOM
  // (inactive pages, the watch page behind the miniplayer).
  const isVisible = (element: Element): boolean => {
    const candidate = element as Element & { checkVisibility?: () => boolean };
    return typeof candidate.checkVisibility === "function"
      ? candidate.checkVisibility()
      : element.getClientRects().length > 0;
  };

  const visibleTextIn = (root: Element, selector: string): string | null => {
    try {
      for (const element of Array.from(root.querySelectorAll(selector))) {
        const text = element.textContent?.replace(/\s+/g, " ").trim();
        if (text && isVisible(element)) {
          return text.slice(0, 1_000);
        }
      }
    } catch {
      // Ignore selectors the page cannot evaluate.
    }
    return null;
  };

  // On a playlist page, read only the visible playlist header. The watch-page
  // selectors below would otherwise match a previously played video that
  // YouTube keeps in the DOM (for example behind the miniplayer).
  const isPlaylistPage = location.pathname.replace(/\/+$/, "") === "/playlist";
  let playlistHeader: Element | null = null;
  if (isPlaylistPage) {
    try {
      playlistHeader =
        Array.from(
          document.querySelectorAll(
            "ytd-playlist-header-renderer, yt-page-header-renderer, yt-page-header-view-model, ytmusic-responsive-header-renderer, ytmusic-detail-header-renderer",
          ),
        ).find(isVisible) ?? null;
    } catch {
      playlistHeader = null;
    }
  }

  const playlistDetails = (): { title: string | null; owner: string | null } => {
    if (!playlistHeader) {
      return { title: null, owner: null };
    }
    const owner = visibleTextIn(
      playlistHeader,
      'a[href^="/@"], a[href*="youtube.com/@"], a[href*="/channel/"], a[href^="channel/"], a[href^="/c/"], a[href^="/user/"]',
    );
    return {
      title: visibleTextIn(playlistHeader, "h1, #title"),
      owner: owner ? owner.replace(/^by\s+/i, "").trim() || null : null,
    };
  };

  const playlist = isPlaylistPage ? playlistDetails() : null;

  const youtube = {
    liveTitle: playlist ? playlist.title : firstTextOf([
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
    channelName: playlist ? playlist.owner : firstTextOf([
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

  // Where this document was loaded. Single-page apps change location.href
  // with pushState but keep the navigation entry of the original load.
  let loadedUrl: string | null = null;
  try {
    const entry = performance.getEntriesByType("navigation")[0];
    loadedUrl = entry && typeof entry.name === "string" && entry.name ? entry.name : null;
  } catch {
    loadedUrl = null;
  }

  return {
    url: location.href,
    loadedUrl,
    documentTitle: document.title,
    meta,
    canonicalUrl,
    jsonLd,
    microdata,
    youtube,
  };
}
