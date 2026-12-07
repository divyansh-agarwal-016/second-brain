import request from "supertest";
import { describe, expect, it, vi } from "vitest";

// Never load the developer's real backend/.env into the test process.
vi.mock("dotenv", () => ({ config: vi.fn() }));

const { createApp } = await import("../src/app");
const { apiTokenWarning, loadEnv } = await import("../src/config/env");

const TOKEN = "test-token";

describe("CORS", () => {
  const app = createApp({ apiToken: TOKEN });

  it.each([
    "chrome-extension://abcdefghijklmnopabcdefghijklmnop",
    "moz-extension://3f1c9a52-8a49-4d4e-9b1e-0123456789ab",
  ])("allows the extension origin %s", async (origin) => {
    const response = await request(app).get("/health").set("Origin", origin);

    expect(response.headers["access-control-allow-origin"]).toBe(origin);
  });

  it.each(["https://evil.example", "http://localhost:5173", "null"])(
    "gives no CORS access to the web page origin %s",
    async (origin) => {
      const response = await request(app).get("/health").set("Origin", origin);

      expect(response.headers["access-control-allow-origin"]).toBeUndefined();
    },
  );

  it("answers a web page's preflight without allowing the request", async () => {
    const response = await request(app)
      .options("/api/pages")
      .set("Origin", "https://evil.example")
      .set("Access-Control-Request-Method", "POST")
      .set("Access-Control-Request-Headers", "content-type,x-api-token");

    expect(response.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("allows an extension's preflight with the token header", async () => {
    const origin = "chrome-extension://abcdefghijklmnopabcdefghijklmnop";
    const response = await request(app)
      .options("/api/pages")
      .set("Origin", origin)
      .set("Access-Control-Request-Method", "POST")
      .set("Access-Control-Request-Headers", "content-type,x-api-token");

    expect(response.status).toBe(204);
    expect(response.headers["access-control-allow-origin"]).toBe(origin);
    expect(response.headers["access-control-allow-headers"]).toMatch(/x-api-token/i);
  });

  it("allows extra origins from CORS_ORIGINS", async () => {
    const custom = createApp({ apiToken: TOKEN, corsOrigins: ["https://app.example.com"] });

    const allowed = await request(custom).get("/health").set("Origin", "https://app.example.com");
    const other = await request(custom).get("/health").set("Origin", "https://evil.example");

    expect(allowed.headers["access-control-allow-origin"]).toBe("https://app.example.com");
    expect(other.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("still requires the API token from an allowed origin", async () => {
    const response = await request(app)
      .get("/api/ping")
      .set("Origin", "chrome-extension://abcdefghijklmnopabcdefghijklmnop");

    expect(response.status).toBe(401);
  });

  it("still serves clients that send no Origin (curl, health checks)", async () => {
    const response = await request(app).get("/api/ping").set("x-api-token", TOKEN);

    expect(response.status).toBe(200);
  });
});

describe("response headers", () => {
  const app = createApp({ apiToken: TOKEN });

  it("stops browsers and proxies from storing API responses", async () => {
    const response = await request(app).get("/api/ping").set("x-api-token", TOKEN);

    expect(response.headers["cache-control"]).toBe("no-store");
    expect(response.headers["x-content-type-options"]).toBe("nosniff");
  });

  it("does not advertise Express", async () => {
    const response = await request(app).get("/health");

    expect(response.headers["x-powered-by"]).toBeUndefined();
  });
});

describe("behind a reverse proxy (TRUST_PROXY)", () => {
  it("uses the client address from X-Forwarded-For only when told to trust the proxy", async () => {
    const proxied = createApp({ apiToken: TOKEN, trustProxy: 1 });
    const direct = createApp({ apiToken: TOKEN });

    expect(proxied.get("trust proxy")).toBe(1);
    expect(direct.get("trust proxy")).toBe(false);

    const response = await request(proxied)
      .get("/api/ping")
      .set("x-api-token", TOKEN)
      .set("X-Forwarded-For", "203.0.113.9");
    expect(response.status).toBe(200);
  });

  it("rate-limits each forwarded client separately", async () => {
    const app = createApp({ apiToken: TOKEN, trustProxy: 1 });
    const ping = (ip: string) =>
      request(app).get("/api/ping").set("x-api-token", TOKEN).set("X-Forwarded-For", ip);

    let last = await ping("203.0.113.1");
    for (let i = 1; i < 121; i += 1) last = await ping("203.0.113.1");
    expect(last.status).toBe(429);

    expect((await ping("203.0.113.2")).status).toBe(200);
  });
});

describe("production environment settings", () => {
  it("parses CORS_ORIGINS and TRUST_PROXY", () => {
    const env = loadEnv({
      API_TOKEN: "t",
      CORS_ORIGINS: " https://app.example.com , https://admin.example.com/ ",
      TRUST_PROXY: "1",
    });

    expect(env.CORS_ORIGINS).toEqual(["https://app.example.com", "https://admin.example.com"]);
    expect(env.TRUST_PROXY).toBe(1);
  });

  it("leaves both unset by default (no extra origins, no trusted proxy)", () => {
    const env = loadEnv({ API_TOKEN: "t", TRUST_PROXY: " ", CORS_ORIGINS: "" });

    expect(env.CORS_ORIGINS).toBeUndefined();
    expect(env.TRUST_PROXY).toBeUndefined();
    expect(loadEnv({ API_TOKEN: "t", TRUST_PROXY: "0" }).TRUST_PROXY).toBe(false);
  });

  it.each([["*"], ["not a url"], ["https://app.example.com/path"], ["http://*.example.com"]])(
    "rejects the CORS origin %s",
    (value) => {
      expect(() => loadEnv({ API_TOKEN: "t", CORS_ORIGINS: value })).toThrow(/CORS_ORIGINS/);
    },
  );

  it.each([["true"], ["-1"], ["abc"], ["1.5"]])("rejects TRUST_PROXY=%s", (value) => {
    expect(() => loadEnv({ API_TOKEN: "t", TRUST_PROXY: value })).toThrow(/TRUST_PROXY/);
  });

  it("warns about a short API token without printing it", () => {
    const warning = apiTokenWarning("short-token");

    expect(warning).toMatch(/32/);
    expect(warning).not.toContain("short-token");
    expect(apiTokenWarning("a".repeat(64))).toBeNull();
  });
});
