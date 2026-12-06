import { TITLE_MAX_LENGTH } from "../extractors/helpers";
import {
  SUGGESTED_TYPES,
  type PageMetadata,
  type SuggestedType,
} from "../extractors/types";

/**
 * Pure logic for the popup's review fields (Title, URL, Type). No DOM access,
 * so it can be unit-tested and later reused when saving is added.
 */

export interface ReviewValues {
  title: string;
  url: string;
  type: SuggestedType | null;
}

/** Raw strings as read from the form controls. */
export interface ReviewInput {
  title: string;
  url: string;
  type: string;
}

export type ReviewField = keyof ReviewValues;

export interface ReviewResult {
  values: ReviewValues;
  errors: Partial<Record<ReviewField, string>>;
}

export function reviewValuesFromMetadata(metadata: PageMetadata): ReviewValues {
  return {
    title: metadata.title,
    url: metadata.url,
    type: metadata.type,
  };
}

function isSuggestedType(value: string): value is SuggestedType {
  return (SUGGESTED_TYPES as readonly string[]).includes(value);
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * Trims and checks the user's edits. An empty type means "not set" and is
 * valid: the user can choose it later.
 */
export function validateReview(input: ReviewInput): ReviewResult {
  const title = input.title.replace(/\s+/g, " ").trim();
  const url = input.url.trim();
  const rawType = input.type.trim();

  const errors: ReviewResult["errors"] = {};

  if (!title) {
    errors.title = "Enter a title.";
  } else if (title.length > TITLE_MAX_LENGTH) {
    errors.title = `Keep the title under ${TITLE_MAX_LENGTH} characters.`;
  }

  if (!url) {
    errors.url = "Enter the page URL.";
  } else if (!isHttpUrl(url)) {
    errors.url = "Enter a complete http:// or https:// URL.";
  }

  let type: SuggestedType | null = null;
  if (rawType) {
    if (isSuggestedType(rawType)) {
      type = rawType;
    } else {
      errors.type = "Choose one of the listed types.";
    }
  }

  return { values: { title, url, type }, errors };
}
