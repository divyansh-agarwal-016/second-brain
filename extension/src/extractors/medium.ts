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

export const mediumExtractor: Extractor = {
  name: "medium",

  matches(url: URL): boolean {
    return detectSite(url.hostname) === "medium";
  },

  async extract(context: ExtractionContext): Promise<PageMetadata> {
    const title =
      firstText(
        metaValue(context.snapshot, "og:title"),
        metaValue(context.snapshot, "twitter:title"),
        context.snapshot.jsonLd.headline,
        context.snapshot.jsonLd.name,
        stripSiteSuffix(context.snapshot.documentTitle, ["Medium"]),
        context.tabTitle,
      ) ?? "Medium article";

    const description =
      metaText(
        context.snapshot,
        "og:description",
        "description",
        "twitter:description",
      ) ??
      cleanText(context.snapshot.jsonLd.description) ??
      cleanText(context.snapshot.microdata.description);

    const publication =
      metaText(context.snapshot, "og:site_name", "application-name") ??
      cleanText(context.snapshot.jsonLd.publisher) ??
      "Medium";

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
      title: cleanText(title, TITLE_MAX_LENGTH) ?? "Medium article",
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
