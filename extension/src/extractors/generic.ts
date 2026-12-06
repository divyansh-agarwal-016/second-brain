import {
  cleanText,
  firstText,
  hostnameWithoutWww,
  metaText,
  metaValue,
  TITLE_MAX_LENGTH,
} from "./helpers";
import type { Extractor, ExtractionContext, PageMetadata } from "./types";
import { chooseCanonicalUrl, resolveHttpUrl } from "./url";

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

    const title =
      firstText(
        metaValue(context.snapshot, "og:title"),
        metaValue(context.snapshot, "twitter:title"),
        context.snapshot.jsonLd.headline,
        context.snapshot.jsonLd.name,
        context.snapshot.microdata.headline,
        context.snapshot.documentTitle,
        context.tabTitle,
      ) ?? "Untitled page";

    const description =
      metaText(
        context.snapshot,
        "og:description",
        "twitter:description",
        "description",
      ) ??
      cleanText(context.snapshot.jsonLd.description) ??
      cleanText(context.snapshot.microdata.description);

    const publication =
      metaText(context.snapshot, "og:site_name", "application-name") ??
      cleanText(context.snapshot.jsonLd.publisher) ??
      hostnameWithoutWww(hostname);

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
      title: cleanText(title, TITLE_MAX_LENGTH) ?? "Untitled page",
      url: chooseCanonicalUrl(
        context.activeUrl,
        context.snapshot.canonicalUrl ??
          context.snapshot.jsonLd.url ??
          context.snapshot.microdata.url,
      ),
      type: "Blog",
      description,
      thumbnailUrl,
      publication,
      warning: null,
    };
  },
};
