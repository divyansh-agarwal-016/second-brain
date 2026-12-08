import { describe, expect, it } from "vitest";
import { describeForLog } from "../src/middleware/error-handler";

describe("describeForLog", () => {
  it("logs the stack, never extra properties attached to the error", () => {
    const error = Object.assign(new Error("Notion request failed"), {
      headers: { authorization: "Bearer ntn_should_never_be_logged_0123456789" },
      body: { whySaved: "private note" },
    });

    const line = describeForLog(error);

    expect(line).toContain("Error: Notion request failed");
    expect(line).not.toContain("ntn_should_never_be_logged");
    expect(line).not.toContain("private note");
  });

  it("adds the cause's code, such as a network failure", () => {
    const error = new TypeError("fetch failed", { cause: Object.assign(new Error("x"), { code: "ECONNRESET" }) });
    expect(describeForLog(error)).toMatch(/TypeError: fetch failed[\s\S]*\(cause: ECONNRESET\)$/);
  });

  it("does not print non-Error values, which could be anything", () => {
    expect(describeForLog({ token: "secret-value" })).toBe("non-Error value of type object");
    expect(describeForLog("secret-value")).toBe("non-Error value of type string");
  });
});
