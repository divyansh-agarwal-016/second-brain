/**
 * Pure URL classification for the active tab. This module deliberately has no
 * browser imports so it can be unit-tested in Node and reused by the popup and
 * background script.
 */

export type PageSite = "youtube" | "medium" | "substack" | "generic";

export interface PageInfo {
  url: string;
  title: string;
  hostname: string | null;
  site: PageSite | null;
  supported: boolean;
  unsupportedReason: string | null;
}

export interface ClassifiedUrl {
  url: string;
  hostname: string | null;
  site: PageSite | null;
  supported: boolean;
  unsupportedReason: string | null;
}

function normaliseHostname(hostname: string): string | null {
  const normalised = hostname.toLowerCase().replace(/\.$/, "");
  return normalised.length > 0 ? normalised : null;
}

function isDomainOrSubdomain(hostname: string, domain: string): boolean {
  return hostname === domain || hostname.endsWith(`.${domain}`);
}

export function detectSite(hostname: string | null): PageSite {
  if (!hostname) {
    return "generic";
  }

  if (
    isDomainOrSubdomain(hostname, "youtube.com") ||
    isDomainOrSubdomain(hostname, "youtu.be")
  ) {
    return "youtube";
  }

  if (isDomainOrSubdomain(hostname, "medium.com")) {
    return "medium";
  }

  if (isDomainOrSubdomain(hostname, "substack.com")) {
    return "substack";
  }

  return "generic";
}

function unsupportedReasonForProtocol(protocol: string): string {
  switch (protocol) {
    case "file:":
      return "Local files are not supported. Open the page over http:// or https://.";
    case "about:":
    case "chrome:":
    case "edge:":
    case "brave:":
    case "firefox:":
      return "This is a browser page, not a website. Open a normal web page and try again.";
    case "chrome-extension:":
    case "moz-extension:":
      return "Extension pages are not supported. Open a normal web page and try again.";
    case "data:":
    case "blob:":
    case "javascript:":
      return "This page has no normal web address. Open a regular web page and try again.";
    default:
      return `The ${protocol.replace(/:$/, "")} scheme is not supported. Open a page over http:// or https://.`;
  }
}

export function classifyPageUrl(rawUrl: string): ClassifiedUrl {
  const url = rawUrl.trim();

  if (!url) {
    return {
      url: "",
      hostname: null,
      site: null,
      supported: false,
      unsupportedReason: "The active tab does not expose a URL.",
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return {
      url,
      hostname: null,
      site: null,
      supported: false,
      unsupportedReason: "The active tab's URL could not be read.",
    };
  }

  const hostname = normaliseHostname(parsed.hostname);

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return {
      url,
      hostname,
      site: null,
      supported: false,
      unsupportedReason: unsupportedReasonForProtocol(parsed.protocol),
    };
  }

  return {
    url,
    hostname,
    site: detectSite(hostname),
    supported: true,
    unsupportedReason: null,
  };
}

export function describePage(rawUrl: string, rawTitle: string): PageInfo {
  const classified = classifyPageUrl(rawUrl);
  const title = rawTitle.trim() || "Untitled page";

  return { ...classified, title };
}
