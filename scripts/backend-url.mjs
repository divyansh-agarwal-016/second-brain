/**
 * Rules for the backend URL built into the extension (SBC_API_URL), kept
 * apart from build.mjs so they can be tested without running a build.
 */

export const DEVELOPMENT_BACKEND_URL = "http://localhost:3000";

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Names that only resolve inside a local network, never on the internet. */
const LOCAL_SUFFIXES = [".localhost", ".local", ".internal", ".lan", ".home.arpa", ".intranet", ".corp"];

function ipv4Octets(hostname) {
  const parts = hostname.split(".");
  if (parts.length !== 4 || !parts.every((part) => /^\d{1,3}$/.test(part))) return null;
  const octets = parts.map(Number);
  return octets.every((octet) => octet <= 255) ? octets : null;
}

/** Loopback, private (RFC 1918), shared (CGNAT), link-local or unspecified. */
function isPrivateIpv4([a, b]) {
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168)
  );
}

function isPrivateIpv6(hostname) {
  const address = hostname.slice(1, -1).toLowerCase();
  if (address === "::" || address === "::1") return true;
  // Unique local (fc00::/7) and link-local (fe80::/10).
  if (/^f[cd][0-9a-f]{0,2}:/.test(address) || /^fe[89ab][0-9a-f]?:/.test(address)) return true;
  // IPv4-mapped (::ffff:a.b.c.d, which URL writes as ::ffff:hhhh:hhhh).
  const mapped = address.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (mapped) {
    const high = parseInt(mapped[1], 16);
    const low = parseInt(mapped[2], 16);
    return isPrivateIpv4([high >> 8, high & 255, low >> 8, low & 255]);
  }
  return false;
}

/**
 * True for an address that only works on this computer or a local network:
 * loopback, private and link-local IP addresses, single-label names and
 * local-only suffixes. `hostname` is URL.hostname (already normalised: IPv4
 * written in hex or as one number becomes dotted decimal).
 */
export function isLocalNetworkHost(hostname) {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  if (host.startsWith("[")) return isPrivateIpv6(host);
  const octets = ipv4Octets(host);
  if (octets) return isPrivateIpv4(octets);
  if (!host.includes(".")) return true;
  return LOCAL_SUFFIXES.some((suffix) => host.endsWith(suffix));
}

/**
 * True for names and addresses reserved for documentation and testing, which
 * never belong to a real deployment: example.com/.net/.org and their
 * subdomains, the .example, .invalid and .test top-level domains (RFC 2606,
 * RFC 6761), and the IPv4 documentation ranges (RFC 5737). A production
 * build with one of these would ship an extension that cannot reach any API.
 */
export function isPlaceholderHost(hostname) {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  if (["example.com", "example.net", "example.org"].some((domain) => host === domain || host.endsWith(`.${domain}`))) {
    return true;
  }
  if ([".example", ".invalid", ".test"].some((suffix) => host.endsWith(suffix))) return true;
  const octets = ipv4Octets(host);
  if (!octets) return false;
  const [a, b, c] = octets;
  return (a === 192 && b === 0 && c === 2) || (a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113);
}

/**
 * The backend the extension uses until the user changes it in Settings.
 * Development: SBC_API_URL or http://localhost:3000.
 * Production: SBC_API_URL is required and must be an https address on the
 * public internet. Throws an Error explaining what is wrong.
 */
export function resolveBackendUrl(configuredValue, mode) {
  const configured = configuredValue?.trim();

  if (!configured) {
    if (mode === "production") {
      throw new Error(
        "A production build needs the hosted API URL: set SBC_API_URL to your deployed backend, for example SBC_API_URL=https://your-api.onrender.com npm run build:prod",
      );
    }
    return DEVELOPMENT_BACKEND_URL;
  }

  let url;
  try {
    url = new URL(configured);
  } catch {
    throw new Error(`SBC_API_URL is not a valid URL: ${configured}`);
  }

  if (url.username || url.password || url.search || url.hash) {
    throw new Error("SBC_API_URL must not contain a user name, password, query or #fragment.");
  }
  const local = LOOPBACK_HOSTS.has(url.hostname);
  if (mode === "production" && (url.protocol !== "https:" || local)) {
    throw new Error(`SBC_API_URL must be an https:// address of the hosted API for a production build, not ${url.origin}.`);
  }
  if (mode === "production" && isLocalNetworkHost(url.hostname)) {
    throw new Error(
      `SBC_API_URL must be reachable from the internet for a production build, not the local-network address ${url.origin}.`,
    );
  }
  if (mode === "production" && isPlaceholderHost(url.hostname)) {
    throw new Error(
      `SBC_API_URL is a documentation placeholder (${url.hostname}), not a deployed backend. Use the URL of your hosted API.`,
    );
  }
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) {
    throw new Error("SBC_API_URL must use https:// (http:// is only allowed for localhost).");
  }
  return url.href.replace(/\/+$/, "");
}
