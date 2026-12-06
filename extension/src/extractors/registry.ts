import { genericExtractor } from "./generic";
import { mediumExtractor } from "./medium";
import { substackExtractor } from "./substack";
import type { Extractor } from "./types";
import { youtubeExtractor } from "./youtube";

/**
 * Order matters only for readability: every specialised extractor has a
 * disjoint host match, and the generic extractor is the final fallback.
 */
export const EXTRACTORS: readonly Extractor[] = [
  youtubeExtractor,
  mediumExtractor,
  substackExtractor,
  genericExtractor,
];

export function selectExtractor(url: URL): Extractor {
  return EXTRACTORS.find((extractor) => extractor.matches(url)) ?? genericExtractor;
}
