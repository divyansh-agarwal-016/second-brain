/**
 * Rules for the backend URL. No browser APIs, so the background's request
 * code and tests can use them directly.
 */

export function normalizeBackendUrl(value: string): string {
  return value.trim().replace(/\/+$/, "");
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Why a backend URL cannot be used, or null if it can. The API token is sent
 * with every request, so anything but this computer must use HTTPS.
 */
export function backendUrlProblem(value: string): string | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return "Enter a complete backend URL, for example https://api.example.com.";
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return "The backend URL must start with https:// (or http:// for this computer).";
  }
  if (!url.hostname) {
    return "Enter a complete backend URL, for example https://api.example.com.";
  }
  if (url.protocol === "http:" && !LOOPBACK_HOSTS.has(url.hostname)) {
    return "Use HTTPS for a backend on another computer, so the API token is not sent unencrypted. Plain http:// is only allowed for localhost.";
  }
  if (url.username || url.password) {
    return "Remove the user name or password from the backend URL. The API token is entered separately.";
  }
  if (url.search || url.hash || value.includes("#") || value.includes("?")) {
    return "Remove the query or # part from the backend URL.";
  }
  return null;
}

export function isValidBackendUrl(value: string): boolean {
  return backendUrlProblem(value) === null;
}

/**
 * A match pattern for the backend origin. The path is deliberately ignored;
 * host permissions are granted per origin.
 */
export function backendOriginPattern(backendUrl: string): string {
  const url = new URL(backendUrl);
  return `${url.origin}/*`;
}
