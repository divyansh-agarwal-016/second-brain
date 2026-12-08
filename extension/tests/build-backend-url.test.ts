import { describe, expect, it } from "vitest";
import {
  DEVELOPMENT_BACKEND_URL,
  isLocalNetworkHost,
  isPlaceholderHost,
  resolveBackendUrl,
} from "../../scripts/backend-url.mjs";

/** The backend URL built into the extension (SBC_API_URL), see scripts/build.mjs. */

describe("resolveBackendUrl: production builds", () => {
  it.each([
    ["https://second-brain-api.onrender.com", "https://second-brain-api.onrender.com"],
    ["https://second-brain-api.onrender.com/", "https://second-brain-api.onrender.com"],
    ["https://sbc.my-domain.dev/api", "https://sbc.my-domain.dev/api"],
    ["https://api.my-domain.dev:8443", "https://api.my-domain.dev:8443"],
    // A public IP address is unusual but reachable.
    ["https://8.8.4.4", "https://8.8.4.4"],
  ])("accepts the public https address %s", (value, expected) => {
    expect(resolveBackendUrl(value, "production")).toBe(expected);
  });

  it("requires an address", () => {
    expect(() => resolveBackendUrl(undefined, "production")).toThrow(/needs the hosted API URL/);
    expect(() => resolveBackendUrl("  ", "production")).toThrow(/needs the hosted API URL/);
  });

  it.each([
    "http://api.example.com",
    "http://localhost:3000",
    "https://localhost:3000",
    "https://127.0.0.1",
    "https://[::1]:3000",
  ])("rejects %s (not https, or this computer)", (value) => {
    expect(() => resolveBackendUrl(value, "production")).toThrow(/https:\/\/ address of the hosted API/);
  });

  it.each([
    // Audit B8: private-network https hosts used to be accepted.
    "https://192.168.1.5",
    "https://10.0.0.2",
    "https://172.16.4.1",
    "https://172.31.255.255",
    "https://169.254.169.254",
    "https://100.64.0.1",
    "https://0.0.0.0",
    "https://127.1.2.3",
    // Other spellings of private addresses, normalised by URL.
    "https://0x0a.0.0.2",
    "https://3232235781",
    "https://[fd12:3456::1]",
    "https://[fe80::1]",
    "https://[::ffff:192.168.1.5]",
    // Names that only resolve on a local network.
    "https://nas",
    "https://backend.local",
    "https://api.internal",
    "https://router.lan",
    "https://box.home.arpa",
    "https://dev.localhost",
  ])("rejects the local-network address %s", (value) => {
    expect(() => resolveBackendUrl(value, "production")).toThrow(/reachable from the internet/);
  });

  it.each([
    "https://user:pass@api.example.com",
    "https://api.example.com/?key=1",
    "https://api.example.com/#x",
  ])("rejects credentials, queries and fragments in %s", (value) => {
    expect(() => resolveBackendUrl(value, "production")).toThrow(/user name, password, query or #fragment/);
  });

  it("rejects something that is not a URL", () => {
    expect(() => resolveBackendUrl("api.example.com", "production")).toThrow(/not a valid URL/);
  });
});

describe("resolveBackendUrl: documentation placeholders", () => {
  it.each([
    "https://api.example.com",
    "https://example.org",
    "https://sbc.example.net/api",
    "https://api.example",
    "https://api.invalid",
    "https://backend.test",
    "https://203.0.113.7",
    "https://198.51.100.20",
    "https://192.0.2.1",
  ])("refuses %s in a production build", (value) => {
    expect(() => resolveBackendUrl(value, "production")).toThrow(/documentation placeholder/);
  });

  it("still allows them in a development build", () => {
    expect(resolveBackendUrl("https://api.example.com", "development")).toBe("https://api.example.com");
  });

  it.each([
    ["example.com", true],
    ["API.EXAMPLE.COM.", true],
    ["myexample.com", false],
    ["example.com.au", false],
    ["second-brain-api.onrender.com", false],
    ["203.0.113.255", true],
    ["203.0.114.1", false],
  ])("isPlaceholderHost(%s) is %s", (host, expected) => {
    expect(isPlaceholderHost(host)).toBe(expected);
  });
});

describe("resolveBackendUrl: development builds", () => {
  it("defaults to the local backend", () => {
    expect(resolveBackendUrl(undefined, "development")).toBe(DEVELOPMENT_BACKEND_URL);
    expect(DEVELOPMENT_BACKEND_URL).toBe("http://localhost:3000");
  });

  it("still allows local and private-network backends for testing", () => {
    expect(resolveBackendUrl("http://127.0.0.1:3999", "development")).toBe("http://127.0.0.1:3999");
    expect(resolveBackendUrl("https://192.168.1.5", "development")).toBe("https://192.168.1.5");
  });

  it("still refuses plain http to another computer", () => {
    expect(() => resolveBackendUrl("http://192.168.1.5", "development")).toThrow(/only allowed for localhost/);
  });
});

describe("isLocalNetworkHost", () => {
  it.each(["api.example.com", "172.32.0.1", "100.128.0.1", "192.169.0.1", "[2001:db8::1]", "local.example.com"])(
    "treats %s as public",
    (host) => {
      expect(isLocalNetworkHost(host)).toBe(false);
    },
  );
});
