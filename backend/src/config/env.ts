import { fileURLToPath } from "node:url";
import { config } from "dotenv";
import { z } from "zod";
import { DEFAULT_PORT } from "@sbc/shared";

// Load backend/.env regardless of the directory the process was started from.
config({
  path: fileURLToPath(new URL("../../.env", import.meta.url)),
  quiet: true,
});

// Values copied unchanged from .env.example count as "not set".
const PLACEHOLDERS = new Set([
  "your_notion_integration_secret",
  "your_content_library_database_id",
  "your_content_library_data_source_id",
]);

/** Optional setting: blank or an .env.example placeholder becomes undefined. */
const optionalSetting = z
  .string()
  .optional()
  .transform((value) => {
    const trimmed = value?.trim();
    return trimmed && !PLACEHOLDERS.has(trimmed) ? trimmed : undefined;
  });

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(DEFAULT_PORT),
  API_TOKEN: z.string().trim().min(1, "API_TOKEN is required"),
  // Notion settings are optional so the backend still starts without them;
  // /api/notion/schema reports what is missing.
  NOTION_TOKEN: optionalSetting,
  NOTION_DATABASE_ID: optionalSetting,
  NOTION_DATA_SOURCE_ID: optionalSetting,
});

export interface Env {
  PORT: number;
  API_TOKEN: string;
  NOTION_TOKEN?: string | undefined;
  NOTION_DATABASE_ID?: string | undefined;
  NOTION_DATA_SOURCE_ID?: string | undefined;
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = envSchema.safeParse(source);

  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join(".") || "env"}: ${issue.message}`)
      .join("; ");

    throw new Error(
      `Invalid environment configuration (${details}). ` +
        "Copy backend/.env.example to backend/.env and set API_TOKEN.",
    );
  }

  return result.data;
}
