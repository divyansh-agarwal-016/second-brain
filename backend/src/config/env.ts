import { z } from "zod";
import { DEFAULT_PORT } from "@sbc/shared";

/**
 * Backend settings from the environment. Locally they come from backend/.env
 * (loaded by server.ts); on a host, from its environment variables. Nothing
 * here is ever sent to the extension.
 */

// Values copied unchanged from .env.example count as "not set".
const PLACEHOLDERS = new Set([
  "your_notion_integration_secret",
  "your_content_library_database_id",
  "your_content_library_data_source_id",
]);

/**
 * The API_TOKEN value in .env.example. It is public (it is in this
 * repository), so a backend started with it would accept anyone: refuse it.
 */
export const EXAMPLE_API_TOKEN = "replace-with-a-long-random-token";

/** Shorter API tokens are accepted but reported at startup. */
export const MIN_API_TOKEN_LENGTH = 32;

/** Optional setting: blank or an .env.example placeholder becomes undefined. */
const optionalSetting = z
  .string()
  .optional()
  .transform((value) => {
    const trimmed = value?.trim();
    return trimmed && !PLACEHOLDERS.has(trimmed) ? trimmed : undefined;
  });

/** Comma-separated exact origins (scheme://host[:port]), for CORS. */
const originList = z
  .string()
  .optional()
  .transform((value, context) => {
    if (!value?.trim()) return undefined;
    const origins: string[] = [];
    for (const entry of value.split(",")) {
      const candidate = entry.trim().replace(/\/+$/, "");
      if (!candidate) continue;
      let origin: string | null = null;
      try {
        const url = new URL(candidate);
        origin = url.origin !== "null" && url.origin === candidate ? url.origin : null;
      } catch {
        origin = null;
      }
      if (!origin || candidate.includes("*")) {
        context.addIssue({
          code: "custom",
          message: `"${entry.trim()}" is not an origin like https://app.example.com`,
        });
        return z.NEVER;
      }
      origins.push(origin);
    }
    return origins;
  });

/** How many reverse proxies sit in front of the backend (0 or unset: none). */
const proxyHops = z
  .string()
  .optional()
  .transform((value, context) => {
    const trimmed = value?.trim();
    if (!trimmed) return undefined;
    if (trimmed === "0" || trimmed === "false") return false as const;
    if (!/^\d+$/.test(trimmed) || Number(trimmed) > 10) {
      context.addIssue({
        code: "custom",
        message: "must be the number of proxies in front of the backend, for example 1",
      });
      return z.NEVER;
    }
    return Number(trimmed);
  });

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(DEFAULT_PORT),
  API_TOKEN: z
    .string()
    .trim()
    .min(1, "API_TOKEN is required")
    .refine((value) => value !== EXAMPLE_API_TOKEN, {
      message:
        "API_TOKEN is still the example value from .env.example, which is public. Generate a new one with: openssl rand -hex 32",
    }),
  // Notion settings are optional so the backend still starts without them;
  // /api/notion/schema reports what is missing.
  NOTION_TOKEN: optionalSetting,
  NOTION_DATABASE_ID: optionalSetting,
  NOTION_DATA_SOURCE_ID: optionalSetting,
  CORS_ORIGINS: originList,
  TRUST_PROXY: proxyHops,
});

export interface Env {
  PORT: number;
  API_TOKEN: string;
  NOTION_TOKEN?: string | undefined;
  NOTION_DATABASE_ID?: string | undefined;
  NOTION_DATA_SOURCE_ID?: string | undefined;
  /** Web origins allowed by CORS besides the extensions'. */
  CORS_ORIGINS?: string[];
  /** Proxy hops to trust for the client address, or false. */
  TRUST_PROXY?: number | false;
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = envSchema.safeParse(source);

  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join(".") || "env"}: ${issue.message}`)
      .join("; ");

    throw new Error(
      `Invalid environment configuration (${details}). ` +
        "Locally, copy backend/.env.example to backend/.env and set API_TOKEN.",
    );
  }

  const { CORS_ORIGINS, TRUST_PROXY, ...env } = result.data;
  return {
    ...env,
    ...(CORS_ORIGINS !== undefined ? { CORS_ORIGINS } : {}),
    ...(TRUST_PROXY !== undefined ? { TRUST_PROXY } : {}),
  };
}

/** A startup warning for a guessable token. Never includes the token. */
export function apiTokenWarning(token: string): string | null {
  return token.length < MIN_API_TOKEN_LENGTH
    ? `Warning: API_TOKEN is shorter than ${MIN_API_TOKEN_LENGTH} characters. Anyone who guesses it can save to your Notion. Generate one with: openssl rand -hex 32`
    : null;
}
