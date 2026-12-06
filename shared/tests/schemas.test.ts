import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  apiErrorSchema,
  healthResponseSchema,
  pingResponseSchema,
} from "../src/index";

describe("shared schemas", () => {
  it("runs Zod without its CSP-triggering JIT probe", () => {
    // shared/src/index.ts sets this at import time. If it is ever removed, the
    // extension background starts probing `new Function("")` under a strict CSP.
    expect(z.config().jitless).toBe(true);
  });

  it("accepts a valid health response", () => {
    expect(
      healthResponseSchema.safeParse({
        ok: true,
        service: "second-brain-capture-api",
        version: "0.1.0",
      }).success,
    ).toBe(true);
  });

  it("accepts a valid ping response", () => {
    expect(pingResponseSchema.safeParse({ ok: true, authenticated: true }).success).toBe(
      true,
    );
  });

  it("accepts the shared error shape", () => {
    expect(
      apiErrorSchema.safeParse({
        ok: false,
        error: { code: "UNAUTHORIZED", message: "Missing or invalid API token." },
      }).success,
    ).toBe(true);
  });

  it("rejects an unknown error code", () => {
    expect(
      apiErrorSchema.safeParse({
        ok: false,
        error: { code: "NOPE", message: "x" },
      }).success,
    ).toBe(false);
  });
});
