import request from "supertest";
import { describe, expect, it } from "vitest";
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

describe("unknown routes", () => {
  it("uses the shared error shape", async () => {
    const response = await request(app).get("/does-not-exist");

    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      ok: false,
      error: {
        code: "INTERNAL",
        message: "Route not found.",
      },
    });
  });
});
