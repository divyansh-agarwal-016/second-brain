import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app";

const app = createApp({ apiToken: "test-token" });

describe("GET /health", () => {
  it("returns service metadata without authentication", async () => {
    const response = await request(app).get("/health");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      ok: true,
      service: "second-brain-capture-api",
      version: "0.1.0",
    });
  });
});

describe("GET /api/ping", () => {
  it("rejects a missing token with the shared error shape", async () => {
    const response = await request(app).get("/api/ping");

    expect(response.status).toBe(401);
    expect(response.body).toEqual({
      ok: false,
      error: {
        code: "UNAUTHORIZED",
        message: "Missing or invalid API token.",
      },
    });
  });

  it("rejects a wrong token", async () => {
    const response = await request(app)
      .get("/api/ping")
      .set("x-api-token", "wrong-token");

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("UNAUTHORIZED");
  });

  it("confirms a valid token", async () => {
    const response = await request(app)
      .get("/api/ping")
      .set("x-api-token", "test-token");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      ok: true,
      authenticated: true,
    });
  });
});

describe("unknown routes (audit B5)", () => {
  const notFound = {
    ok: false,
    error: { code: "NOT_FOUND", message: "Route not found." },
  };

  it("answers an unknown GET route with 404 NOT_FOUND", async () => {
    const response = await request(app).get("/does-not-exist");

    expect(response.status).toBe(404);
    expect(response.headers["content-type"]).toMatch(/^application\/json/);
    expect(response.body).toEqual(notFound);
  });

  it("answers an unknown POST route with 404 NOT_FOUND", async () => {
    const response = await request(app)
      .post("/does-not-exist")
      .send({ url: "https://example.com" });

    expect(response.status).toBe(404);
    expect(response.body).toEqual(notFound);
  });

  it("answers an unknown authenticated API route with 404 NOT_FOUND", async () => {
    for (const call of [
      request(app).get("/api/does-not-exist"),
      request(app).post("/api/does-not-exist").send({}),
      // A known path with the wrong method is unknown too.
      request(app).get("/api/pages"),
    ]) {
      const response = await call.set("x-api-token", "test-token");

      expect(response.status).toBe(404);
      expect(response.headers["cache-control"]).toBe("no-store");
      expect(response.body).toEqual(notFound);
    }
  });

  it("still asks for the token before revealing whether an API route exists", async () => {
    const response = await request(app).get("/api/does-not-exist");

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("UNAUTHORIZED");
  });
});

describe("request bodies (audit B4)", () => {
  const LIMIT_BYTES = 64 * 1024;

  /** A JSON object of exactly `bytes` bytes, with one unexpected field. */
  function bodyOfSize(bytes: number): string {
    const frame = JSON.stringify({ url: "https://example.com/", padding: "" });
    return JSON.stringify({ url: "https://example.com/", padding: "x".repeat(bytes - frame.length) });
  }

  function post(body: string) {
    return request(app)
      .post("/api/check-duplicate")
      .set("x-api-token", "test-token")
      .set("content-type", "application/json")
      .send(body);
  }

  it("parses a body exactly at the limit and passes it to the route", async () => {
    const body = bodyOfSize(LIMIT_BYTES);
    expect(Buffer.byteLength(body)).toBe(LIMIT_BYTES);

    const response = await post(body);

    // The route's own validation ran, so the body was read and parsed.
    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      ok: false,
      error: { code: "VALIDATION", message: "Invalid duplicate check. Unexpected field: padding." },
    });
  });

  it("parses a body just below the limit", async () => {
    const response = await post(bodyOfSize(LIMIT_BYTES - 1));

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION");
  });

  it("rejects a body one byte over the limit with 413 PAYLOAD_TOO_LARGE", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const response = await post(bodyOfSize(LIMIT_BYTES + 1));

    expect(response.status).toBe(413);
    expect(response.headers["content-type"]).toMatch(/^application\/json/);
    expect(response.body).toEqual({
      ok: false,
      error: {
        code: "PAYLOAD_TOO_LARGE",
        message: "Request body is too large. The limit is 64 KB.",
      },
    });
    // A client error, not a server fault: nothing is logged as unhandled.
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });

  it("rejects a much larger body the same way, on any route", async () => {
    const big = JSON.stringify({ url: "https://example.com/", padding: "x".repeat(1024 * 1024) });

    for (const call of [
      request(app).post("/api/pages").set("x-api-token", "test-token"),
      request(app).post("/does-not-exist"),
    ]) {
      const response = await call.set("content-type", "application/json").send(big);

      expect(response.status).toBe(413);
      expect(response.body.error.code).toBe("PAYLOAD_TOO_LARGE");
    }
  });

  it("does not expose a stack trace or parser details", async () => {
    const response = await post(bodyOfSize(LIMIT_BYTES + 1));

    expect(Object.keys(response.body)).toEqual(["ok", "error"]);
    expect(Object.keys(response.body.error)).toEqual(["code", "message"]);
    expect(response.text).not.toMatch(/stack|at \w+ \(|node_modules|PayloadTooLargeError|entity\.too\.large|raw-body|body-parser/i);
  });

  it("still answers malformed JSON with 400 VALIDATION", async () => {
    const response = await post('{"url": "https://example.com/",');

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      ok: false,
      error: { code: "VALIDATION", message: "Request body is not valid JSON." },
    });
    expect(response.text).not.toMatch(/stack|SyntaxError/i);
  });
});
