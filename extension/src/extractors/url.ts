import { normalizePageUrl } from "@sbc/shared/url";

// Shared with the backend's duplicate check, so both normalise identically.
export { normalizePageUrl };

export function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

export function resolveHttpUrl(
  value: string | null | undefined,
  baseUrl: string,
): string | null {
  if (!value || !value.trim()) {
    return null;
  }

  try {
    const resolved = new URL(value.trim(), baseUrl);
    return resolved.protocol === "http:" || resolved.protocol === "https:"
      ? resolved.href
      : null;
  } catch {
    return null;
  }
}

function normaliseHostname(hostname: string): string {
  return hostname.toLowerCase().replace(/\.$/, "");
}

function withoutWww(hostname: string): string {
  const normalised = normaliseHostname(hostname);
  return normalised.startsWith("www.") ? normalised.slice(4) : normalised;
}

function sameSite(left: string, right: string): boolean {
  try {
    return withoutWww(new URL(left).hostname) === withoutWww(new URL(right).hostname);
  } catch {
    return false;
  }
}

/**
 * Uses the page's canonical URL only when it points at the same site as the
 * active tab. A page should not be able to replace the saved URL with an
 * unrelated origin.
 */
export function chooseCanonicalUrl(
  activeUrl: string,
  canonicalUrl: string | null | undefined,
): string {
  const normalizedActive = normalizePageUrl(activeUrl);
  const resolvedCanonical = resolveHttpUrl(canonicalUrl, activeUrl);

  if (!resolvedCanonical || !sameSite(activeUrl, resolvedCanonical)) {
    return normalizedActive;
  }

  return normalizePageUrl(resolvedCanonical);
}
