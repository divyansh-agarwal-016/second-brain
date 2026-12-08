import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

// Never load the developer's real backend/.env into the test process.
vi.mock("dotenv", () => ({ config: vi.fn() }));

const { EXAMPLE_API_TOKEN, loadEnv } = await import("../src/config/env");

describe("loadEnv: Notion settings", () => {
  it("starts without any Notion settings", () => {
    expect(loadEnv({ API_TOKEN: "t" })).toEqual({
      PORT: 3000,
      API_TOKEN: "t",
      NOTION_TOKEN: undefined,
      NOTION_DATABASE_ID: undefined,
      NOTION_DATA_SOURCE_ID: undefined,
    });
  });

  it("treats blank values and .env.example placeholders as not set", () => {
    const env = loadEnv({
      API_TOKEN: "t",
      NOTION_TOKEN: "your_notion_integration_secret",
      NOTION_DATABASE_ID: "your_content_library_database_id",
      NOTION_DATA_SOURCE_ID: "   ",
    });

    expect(env.NOTION_TOKEN).toBeUndefined();
    expect(env.NOTION_DATABASE_ID).toBeUndefined();
    expect(env.NOTION_DATA_SOURCE_ID).toBeUndefined();
  });

  it("keeps real values, trimmed", () => {
    const env = loadEnv({
      API_TOKEN: "t",
      NOTION_TOKEN: " ntn_example ",
      NOTION_DATABASE_ID: "1a2b3c4d5e6f40718293a4b5c6d7e8f9",
    });

    expect(env.NOTION_TOKEN).toBe("ntn_example");
    expect(env.NOTION_DATABASE_ID).toBe("1a2b3c4d5e6f40718293a4b5c6d7e8f9");
  });

  it("refuses the public example token from .env.example", () => {
    const example = readFileSync(new URL("../.env.example", import.meta.url), "utf8").match(/^API_TOKEN=(.*)$/m)?.[1];
    expect(example).toBe(EXAMPLE_API_TOKEN);
    expect(() => loadEnv({ API_TOKEN: EXAMPLE_API_TOKEN })).toThrow(/example value from \.env\.example/);
    expect(() => loadEnv({ API_TOKEN: ` ${EXAMPLE_API_TOKEN} ` })).toThrow(/example value/);
  });

  it("still requires API_TOKEN", () => {
    expect(() => loadEnv({})).toThrow(/API_TOKEN/);
  });
});
