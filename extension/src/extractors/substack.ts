import { detectSite } from "../page/page-info";
import {
  cleanText,
  firstText,
  metaText,
  metaValue,
  stripSiteSuffix,
  TITLE_MAX_LENGTH,
} from "./helpers";
import type { Extractor, ExtractionContext, PageMetadata } from "./types";
import { chooseCanonicalUrl, resolveHttpUrl } from "./url";

function substackPublication(hostname: string | null): string | null {
  if (!hostname) {
    return null;
  }

  const normalised = hostname.toLowerCase().replace(/\.$/, "");
  if (normalised === "substack.com" || normalised === "www.substack.com") {
    return "Substack";
  }

  const suffix = ".substack.com";
  if (!normalised.endsWith(suffix)) {
    return null;
  }

  const prefix = normalised.slice(0, -suffix.length);
  return prefix.split(".").filter(Boolean).pop() ?? null;
}

export const substackExtractor: Extractor = {
  name: "substack",

  matches(url: URL): boolean {
    return detectSite(url.hostname) === "substack";
  },

  async extract(context: ExtractionContext): Promise<PageMetadata> {
    let hostname: string | null = null;
    try {
      hostname = new URL(context.activeUrl).hostname;
    } catch {
      // Fall back to metadata-only publication detection.
    }

    const publication =
      metaText(context.snapshot, "og:site_name", "application-name") ??
      cleanText(context.snapshot.jsonLd.publisher) ??
      substackPublication(hostname) ??
      "Substack";

    const title =
      firstText(
        metaValue(context.snapshot, "og:title"),
        metaValue(context.snapshot, "twitter:title"),
        context.snapshot.jsonLd.headline,
        context.snapshot.jsonLd.name,
        stripSiteSuffix(context.snapshot.documentTitle, [
          "Substack",
          publication,
        ]),
        context.tabTitle,
      ) ?? "Substack article";

    const description =
      metaText(
        context.snapshot,
        "og:description",
        "description",
        "twitter:description",
      ) ??
      cleanText(context.snapshot.jsonLd.description) ??
      cleanText(context.snapshot.microdata.description);

    const thumbnailUrl =
      resolveHttpUrl(
        metaValue(
          context.snapshot,
          "og:image",
          "og:image:url",
          "og:image:secure_url",
          "twitter:image",
          "twitter:image:src",
        ),
        context.activeUrl,
      ) ??
      resolveHttpUrl(context.snapshot.jsonLd.image, context.activeUrl) ??
      resolveHttpUrl(context.snapshot.microdata.image, context.activeUrl);

    return {
      title: cleanText(title, TITLE_MAX_LENGTH) ?? "Substack article",
      url: chooseCanonicalUrl(
        context.activeUrl,
        context.snapshot.canonicalUrl ?? context.snapshot.jsonLd.url,
      ),
      type: "Blog",
      description,
      thumbnailUrl,
      publication,
      warning: null,
    };
  },
};
