import { emptyYouTube } from "./snapshot";
import type { PageSnapshot, StructuredNode, YouTubeSnapshot } from "./types";

/**
 * Validation for the value returned by `collectPageSnapshot()` through
 * `scripting.executeScript`.
 *
 * That value crosses from a web page into the extension, so it is treated as
 * untrusted: every field is type-checked, strings and lists are capped, and
 * malformed parts are dropped rather than passed to the extractors. Written by
 * hand rather than with Zod so that no schema is constructed in the extension
 * outside the shared package's CSP-safe configuration.
 */

const MAX_URL_LENGTH = 4_096;
const MAX_TEXT_LENGTH = 5_000;
const MAX_META_ENTRIES = 64;
const MAX_NODES = 50;
const MAX_TYPES_PER_NODE = 10;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function optionalText(value: unknown, maxLength = MAX_TEXT_LENGTH): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, maxLength) : null;
}

function parseMeta(value: unknown): Record<string, string> {
  if (!isRecord(value)) {
    return {};
  }

  const entries: Array<[string, string]> = [];
  for (const [key, entry] of Object.entries(value)) {
    if (entries.length >= MAX_META_ENTRIES) {
      break;
    }
    const text = optionalText(entry);
    if (key && key.length <= 100 && text) {
      entries.push([key.toLowerCase(), text]);
    }
  }

  // Object.fromEntries defines own properties, so a "__proto__" key from the
  // page cannot change the object's prototype.
  return Object.fromEntries(entries);
}

function parseNode(value: unknown): StructuredNode | null {
  if (!isRecord(value) || !Array.isArray(value.types)) {
    return null;
  }

  const types = value.types
    .map((type) => optionalText(type, 200))
    .filter((type): type is string => type !== null)
    .slice(0, MAX_TYPES_PER_NODE);

  if (types.length === 0) {
    return null;
  }

  return {
    types,
    headline: optionalText(value.headline),
    name: optionalText(value.name),
    description: optionalText(value.description),
    image: optionalText(value.image, MAX_URL_LENGTH),
    url: optionalText(value.url, MAX_URL_LENGTH),
    publisher: optionalText(value.publisher),
  };
}

function parseNodes(value: unknown): StructuredNode[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .slice(0, MAX_NODES)
    .map(parseNode)
    .filter((node): node is StructuredNode => node !== null);
}

function parseYouTube(value: unknown): YouTubeSnapshot {
  if (!isRecord(value)) {
    return emptyYouTube();
  }

  return {
    liveTitle: optionalText(value.liveTitle),
    channelName: optionalText(value.channelName),
    playlistThumbnailUrl: optionalText(value.playlistThumbnailUrl, MAX_URL_LENGTH),
    hasPodcastMarker: value.hasPodcastMarker === true,
  };
}

/**
 * Returns a sanitised snapshot, or `null` when the value is not a usable
 * snapshot at all (not an object, or no page URL or title field). Optional
 * parts that are malformed are replaced with empty values.
 */
export function parsePageSnapshot(value: unknown): PageSnapshot | null {
  if (!isRecord(value)) {
    return null;
  }

  const url = optionalText(value.url, MAX_URL_LENGTH);
  if (!url || typeof value.documentTitle !== "string") {
    return null;
  }

  return {
    url,
    loadedUrl: optionalText(value.loadedUrl, MAX_URL_LENGTH),
    documentTitle: value.documentTitle.slice(0, MAX_TEXT_LENGTH),
    meta: parseMeta(value.meta),
    canonicalUrl: optionalText(value.canonicalUrl, MAX_URL_LENGTH),
    jsonLd: parseNodes(value.jsonLd),
    microdata: parseNodes(value.microdata),
    youtube: parseYouTube(value.youtube),
  };
}

/**
 * True when two URLs name the same document, ignoring only the fragment.
 * Used to discard a snapshot taken from a different page than the tab's.
 */
export function isSameDocument(left: string, right: string): boolean {
  try {
    const a = new URL(left);
    const b = new URL(right);
    a.hash = "";
    b.hash = "";
    return a.href === b.href;
  } catch {
    return false;
  }
}
