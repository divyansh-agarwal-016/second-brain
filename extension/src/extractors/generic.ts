import {
  cleanText,
  firstText,
  hostnameWithoutWww,
  metaText,
  metaValue,
  selectContentNode,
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

    const { snapshot } = context;
    const jsonLd = selectContentNode(snapshot.jsonLd);
    const microdata = selectContentNode(snapshot.microdata);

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
        snapshot.canonicalUrl ?? jsonLd?.url ?? microdata?.url,
      ),
      type: "Blog",
      description,
      thumbnailUrl,
      publication,
      warning: null,
    };
  },
};
