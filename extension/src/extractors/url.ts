const TRACKING_PARAM_PREFIX = "utm_";
const TRACKING_PARAMS = new Set(["si", "fbclid", "gclid"]);

function isTrackingParam(name: string): boolean {
  const lower = name.toLowerCase();
  return lower.startsWith(TRACKING_PARAM_PREFIX) || TRACKING_PARAMS.has(lower);
}

/**
 * Removes the tracking parameters listed in the handoff brief. YouTube's `v`
 * and `list` parameters are never in the removal set, so a video inside a
 * playlist keeps both identifiers.
 */
export function normalizePageUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return "";
  }

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return trimmed;
  }

  for (const name of [...url.searchParams.keys()]) {
    if (isTrackingParam(name)) {
      url.searchParams.delete(name);
    }
  }

  return url.toString();
}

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
