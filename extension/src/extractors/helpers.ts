import { detectSite, type PageSite } from "../page/page-info";
import type { PageSnapshot, StructuredNode } from "./types";

export const TITLE_MAX_LENGTH = 300;
export const DESCRIPTION_MAX_LENGTH = 1_000;

export function cleanText(
  value: string | null | undefined,
  maxLength = DESCRIPTION_MAX_LENGTH,
): string | null {
  if (typeof value !== "string") {
    return null;
  }

  const collapsed = value.replace(/\s+/g, " ").trim();
  if (!collapsed) {
    return null;
  }

  if (collapsed.length <= maxLength) {
    return collapsed;
  }

  return `${collapsed.slice(0, maxLength - 1).trimEnd()}…`;
}

export function firstText(
  ...values: Array<string | null | undefined>
): string | null {
  for (const value of values) {
    const cleaned = cleanText(value, TITLE_MAX_LENGTH);
    if (cleaned) {
      return cleaned;
    }
  }
  return null;
}

export function metaValue(
  snapshot: PageSnapshot,
  ...keys: string[]
): string | null {
  for (const key of keys) {
    const value = snapshot.meta[key.toLowerCase()];
    if (value) {
      return value;
    }
  }
  return null;
}

export function metaText(
  snapshot: PageSnapshot,
  ...keys: string[]
): string | null {
  return cleanText(metaValue(snapshot, ...keys), DESCRIPTION_MAX_LENGTH);
}

/** Every JSON-LD type on the page, lower-cased, from every node. */
export function jsonLdTypes(snapshot: PageSnapshot): string[] {
  return snapshot.jsonLd.flatMap((node) =>
    node.types.map((type) => type.toLowerCase()),
  );
}

/**
 * Reduces a schema.org type, which may be a bare name, a prefixed name or a
 * full IRI, to its lower-case local name: "https://schema.org/BlogPosting",
 * "schema:BlogPosting" and "BlogPosting" all become "blogposting".
 */
export function schemaTypeName(type: string): string {
  return (type.trim().split(/[/#:]/).pop() ?? "").toLowerCase();
}

/**
 * Types that describe the site, its owner or page furniture, never the
 * content being saved.
 */
const NON_CONTENT_TYPES = new Set([
  "website",
  "organization",
  "corporation",
  "localbusiness",
  "person",
  "brand",
  "breadcrumblist",
  "listitem",
  "itemlist",
  "imageobject",
  "sitenavigationelement",
  "wpheader",
  "wpfooter",
  "wpsidebar",
  "searchaction",
  "entrypoint",
  "place",
  "postaladdress",
  "contactpoint",
  "rating",
  "aggregaterating",
  "offer",
  "thing",
]);

function isNonContentType(name: string): boolean {
  return NON_CONTENT_TYPES.has(name) || name.endsWith("organization");
}

/** Article, NewsArticle, TechArticle, BlogPosting, SocialMediaPosting, ... */
function isArticleType(name: string): boolean {
  return name.endsWith("article") || name.endsWith("posting");
}

/** WebPage, ItemPage, AboutPage, ... */
function isPageType(name: string): boolean {
  return name.endsWith("page");
}

/** Lower is better. `null` means the node never describes the content. */
function contentRank(node: StructuredNode): number | null {
  const names = node.types.map(schemaTypeName).filter(Boolean);

  if (names.some(isArticleType)) {
    return 0;
  }

  const contentNames = names.filter((name) => !isNonContentType(name));
  if (contentNames.length === 0) {
    return null;
  }

  // VideoObject, PodcastEpisode, Course, CreativeWork... before a generic
  // WebPage wrapper.
  return contentNames.every(isPageType) ? 2 : 1;
}

/**
 * Chooses the structured-data node that describes the page's content.
 *
 * Article-type nodes win, then other content types, then WebPage. WebSite,
 * Organization, Person and similar nodes are never chosen, whatever their
 * position in the document. Ties keep document order.
 */
export function selectContentNode(
  nodes: readonly StructuredNode[],
): StructuredNode | null {
  let best: StructuredNode | null = null;
  let bestRank = Number.POSITIVE_INFINITY;

  for (const node of nodes) {
    const rank = contentRank(node);
    if (rank !== null && rank < bestRank) {
      best = node;
      bestRank = rank;
    }
  }

  return best;
}

/**
 * Site detection for extractor matching. Unlike `URL.hostname`, this ignores
 * a trailing dot, so `www.youtube.com.` still matches YouTube.
 */
export function siteOf(url: URL): PageSite {
  return detectSite(url.hostname.toLowerCase().replace(/\.$/, "") || null);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Removes a known site-name suffix such as `Example - YouTube` or
 * `Example | Medium`. Returns the original title if stripping would leave
 * nothing.
 */
export function stripSiteSuffix(
  title: string | null,
  suffixes: string[],
): string | null {
  const cleaned = cleanText(title, TITLE_MAX_LENGTH);
  if (!cleaned) {
    return null;
  }

  for (const suffix of suffixes) {
    const pattern = new RegExp(
      `\\s*[|\\-–—]\\s*${escapeRegExp(suffix)}\\s*$`,
      "i",
    );
    const stripped = cleaned.replace(pattern, "").trim();
    if (stripped && stripped !== cleaned) {
      return stripped;
    }
  }

  return cleaned;
}

export function hostnameWithoutWww(hostname: string | null): string | null {
  if (!hostname) {
    return null;
  }

  const normalised = hostname.toLowerCase().replace(/\.$/, "");
  if (!normalised) {
    return null;
  }

  return normalised.startsWith("www.") ? normalised.slice(4) : normalised;
}
