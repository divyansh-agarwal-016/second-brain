import { fileURLToPath } from "node:url";
import { config } from "dotenv";
import { z } from "zod";
import { DEFAULT_PORT } from "@sbc/shared";

// Load backend/.env regardless of the directory the process was started from.
config({
  path: fileURLToPath(new URL("../../.env", import.meta.url)),
  quiet: true,
});

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(DEFAULT_PORT),
  API_TOKEN: z.string().trim().min(1, "API_TOKEN is required"),
});

export interface Env {
  PORT: number;
  API_TOKEN: string;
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
