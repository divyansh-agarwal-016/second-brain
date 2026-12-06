import {
  cleanText,
  firstText,
  metaText,
  metaValue,
  selectContentNode,
  siteOf,
  stripSiteSuffix,
  TITLE_MAX_LENGTH,
} from "./helpers";
import type { Extractor, ExtractionContext, PageMetadata } from "./types";
import { chooseCanonicalUrl, resolveHttpUrl } from "./url";

export const mediumExtractor: Extractor = {
  name: "medium",

  matches(url: URL): boolean {
    return siteOf(url) === "medium";
  },

  async extract(context: ExtractionContext): Promise<PageMetadata> {
    const { snapshot } = context;
    const jsonLd = selectContentNode(snapshot.jsonLd);
    const microdata = selectContentNode(snapshot.microdata);

    const title =
      firstText(
        metaValue(snapshot, "og:title"),
        metaValue(snapshot, "twitter:title"),
        jsonLd?.headline,
        jsonLd?.name,
        stripSiteSuffix(snapshot.documentTitle, ["Medium"]),
        context.tabTitle,
      ) ?? "Medium article";

    const description =
      metaText(snapshot, "og:description", "description", "twitter:description") ??
      cleanText(jsonLd?.description) ??
      cleanText(microdata?.description);

    const publication =
      metaText(snapshot, "og:site_name", "application-name") ??
      cleanText(jsonLd?.publisher) ??
      "Medium";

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
      title: cleanText(title, TITLE_MAX_LENGTH) ?? "Medium article",
      url: chooseCanonicalUrl(
        context.activeUrl,
        snapshot.canonicalUrl ?? jsonLd?.url,
      ),
      type: "Blog",
      description,
      thumbnailUrl,
      publication,
      warning: null,
    };
  },
};
