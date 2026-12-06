import type { PageSnapshot } from "./types";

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

export function jsonLdTypes(snapshot: PageSnapshot): string[] {
  return snapshot.jsonLd.types.map((type) => type.toLowerCase());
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

export function sameTitle(left: string | null, right: string | null): boolean {
  if (!left || !right) {
    return true;
  }
  return left.toLowerCase() === right.toLowerCase();
}
