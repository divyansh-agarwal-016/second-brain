import {
  cleanText,
  firstText,
  hostnameWithoutWww,
  metaText,
  metaValue,
  selectContentNode,
  TITLE_MAX_LENGTH,
} from "./helpers";
import type { Extractor, ExtractionContext, PageMetadata, PageSnapshot } from "./types";
import { chooseCanonicalUrl, normalizePageUrl, resolveHttpUrl } from "./url";
import { isSameDocument } from "./validate-snapshot";

/** Host without www, plus path without a trailing slash: the page a URL names. */
function pageKey(value: string, base: string): string | null {
  try {
    const url = new URL(value, base);
    const host = url.hostname.toLowerCase().replace(/\.$/, "").replace(/^www\./, "");
    return `${host}${url.pathname.replace(/\/+$/, "")}`;
  } catch {
    return null;
  }
}

/**
 * Whether the <head> metadata (og:title, descriptions, image, canonical link,
 * JSON-LD) can be trusted to describe the page now shown.
 *
 * After a normal load it always can, and extraction is unchanged. After
 * in-page navigation (the URL changed since the document loaded, without a
 * reload) single-page apps often update the URL and document.title but leave
 * the head describing the first page. The head is then trusted only when its
 * own URL (og:url, the canonical link or the structured data's url) names the
 * current page; query strings are ignored, as canonical URLs often drop them.
 */
function headDescribesCurrentPage(
  snapshot: PageSnapshot,
  activeUrl: string,
  structuredUrl: string | null | undefined,
): boolean {
  if (!snapshot.loadedUrl || isSameDocument(snapshot.loadedUrl, activeUrl)) {
    return true;
  }
  const headUrl = metaValue(snapshot, "og:url") ?? snapshot.canonicalUrl ?? structuredUrl;
  const current = pageKey(activeUrl, activeUrl);
  return Boolean(headUrl && current && pageKey(headUrl, activeUrl) === current);
}

export const genericExtractor: Extractor = {
  name: "generic",

  matches(): boolean {
    return true;
  },

  async extract(context: ExtractionContext): Promise<PageMetadata> {
    let hostname: string | null = null;
    try {
      hostname = new URL(context.activeUrl).hostname;
    } catch {
      // Keep metadata-only fallbacks below.
    }

    const { snapshot } = context;
    const jsonLd = selectContentNode(snapshot.jsonLd);
    const microdata = selectContentNode(snapshot.microdata);
    const structuredUrl = jsonLd?.url ?? microdata?.url;

    if (!headDescribesCurrentPage(snapshot, context.activeUrl, structuredUrl)) {
      // The head may describe the previous page: use only what tracks
      // navigation. The site name is the same on every page, so it stays.
      return {
        title:
          cleanText(firstText(snapshot.documentTitle, context.tabTitle), TITLE_MAX_LENGTH) ??
          "Untitled page",
        url: normalizePageUrl(context.activeUrl),
        type: "Blog",
        description: null,
        thumbnailUrl: null,
        publication:
          metaText(snapshot, "og:site_name", "application-name") ?? hostnameWithoutWww(hostname),
        warning: null,
      };
    }

    const title =
      firstText(
        metaValue(snapshot, "og:title"),
        metaValue(snapshot, "twitter:title"),
        jsonLd?.headline,
        jsonLd?.name,
        microdata?.headline,
        microdata?.name,
        snapshot.documentTitle,
        context.tabTitle,
      ) ?? "Untitled page";

    const description =
      metaText(snapshot, "og:description", "twitter:description", "description") ??
      cleanText(jsonLd?.description) ??
      cleanText(microdata?.description);

    const publication =
      metaText(snapshot, "og:site_name", "application-name") ??
      cleanText(jsonLd?.publisher) ??
      cleanText(microdata?.publisher) ??
      hostnameWithoutWww(hostname);

    const thumbnailUrl =
      resolveHttpUrl(
        metaValue(
          snapshot,
          "og:image",
          "og:image:url",
          "og:image:secure_url",
          "twitter:image",
          "twitter:image:src",
        ),
        context.activeUrl,
      ) ??
      resolveHttpUrl(jsonLd?.image, context.activeUrl) ??
      resolveHttpUrl(microdata?.image, context.activeUrl);

    return {
      title: cleanText(title, TITLE_MAX_LENGTH) ?? "Untitled page",
      url: chooseCanonicalUrl(
        context.activeUrl,
        snapshot.canonicalUrl ?? structuredUrl,
      ),
      type: "Blog",
      description,
      thumbnailUrl,
      publication,
      warning: null,
    };
  },
};
