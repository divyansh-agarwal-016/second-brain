import cors from "cors";
import express, { type Express } from "express";
import rateLimit from "express-rate-limit";
import {
  ErrorCode,
  RATE_LIMIT_MAX,
  RATE_LIMIT_WINDOW_MS,
  SERVICE_NAME,
  SERVICE_VERSION,
  type HealthResponse,
  type NotionSchemaResponse,
  type PingResponse,
  type YouTubeOEmbedResponse,
} from "@sbc/shared";
import { requireToken } from "./middleware/auth";
import { errorHandler, notFoundHandler } from "./middleware/error-handler";
import { createNotionClient } from "./services/notion/notion-client";
import {
  fetchContentLibrarySchema,
  normaliseNotionId,
  NotionSchemaError,
} from "./services/notion/notion-schema";
import { fetchYouTubeOEmbed } from "./services/youtube-oembed";
import { apiErrorBody } from "./utils/api-error";

export interface NotionOptions {
  token?: string | undefined;
  databaseId?: string | undefined;
  dataSourceId?: string | undefined;
  /** Injected in tests; defaults to the global fetch. */
  fetchImpl?: typeof fetch;
}

export interface CreateAppOptions {
  apiToken: string;
  version?: string;
  notion?: NotionOptions;
}

export function createApp({
  apiToken,
  version = SERVICE_VERSION,
  notion = {},
}: CreateAppOptions): Express {
  if (!apiToken) {
    throw new Error("createApp requires a non-empty API token.");
  }

  const app = express();
  app.disable("x-powered-by");

  // Firefox extension origins are random per install, so CORS cannot be the
  // security boundary. The x-api-token check is. CORS stays permissive so the
  // backend also works from a future hosted UI.
  app.use(cors());
  app.use(express.json({ limit: "64kb" }));

  app.get("/health", (_req, res) => {
    const body: HealthResponse = {
      ok: true,
      service: SERVICE_NAME,
      version,
    };
    res.status(200).json(body);
  });

  const apiLimiter = rateLimit({
    windowMs: RATE_LIMIT_WINDOW_MS,
    limit: RATE_LIMIT_MAX,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    handler: (_req, res) => {
      res
        .status(429)
        .json(
          apiErrorBody(
            ErrorCode.RATE_LIMITED,
            "Too many requests. Try again in a minute.",
          ),
        );
    },
  });

  app.use("/api", apiLimiter, requireToken(apiToken));

  app.get("/api/ping", (_req, res) => {
    const body: PingResponse = {
      ok: true,
      authenticated: true,
    };
    res.status(200).json(body);
  });

  app.get("/api/youtube/oembed", async (req, res) => {
    const rawUrl = req.query.url;

    if (typeof rawUrl !== "string" || !rawUrl.trim()) {
      res
        .status(400)
        .json(
          apiErrorBody(
            ErrorCode.VALIDATION,
            "The url query parameter is required.",
          ),
        );
      return;
    }

    const result = await fetchYouTubeOEmbed(rawUrl);

    if (!result.ok) {
      res.status(result.status).json(apiErrorBody(result.code, result.message));
      return;
    }

    const body: YouTubeOEmbedResponse = {
      ok: true,
      metadata: result.metadata,
    };
    res.status(200).json(body);
  });

  // Read-only: GET requests to Notion only. Nothing is created or changed.
  app.get("/api/notion/schema", async (_req, res) => {
    const configError = (message: string) =>
      res.status(503).json(apiErrorBody(ErrorCode.NOTION_ERROR, message));

    const missing = [
      notion.token ? null : "NOTION_TOKEN",
      notion.databaseId ? null : "NOTION_DATABASE_ID",
    ].filter((name): name is string => name !== null);

    if (missing.length > 0) {
      configError(
        `Notion is not configured. Set ${missing.join(" and ")} in backend/.env and restart the backend.`,
      );
      return;
    }

    const databaseId = normaliseNotionId(notion.databaseId!);
    if (!databaseId) {
      configError("NOTION_DATABASE_ID is not a valid Notion database ID or URL.");
      return;
    }

    let dataSourceId: string | null = null;
    if (notion.dataSourceId) {
      dataSourceId = normaliseNotionId(notion.dataSourceId);
      if (!dataSourceId) {
        configError("NOTION_DATA_SOURCE_ID is not a valid Notion ID.");
        return;
      }
    }

    const client = createNotionClient({
      token: notion.token!,
      ...(notion.fetchImpl ? { fetchImpl: notion.fetchImpl } : {}),
    });

    try {
      const schema = await fetchContentLibrarySchema(client, { databaseId, dataSourceId });
      const body: NotionSchemaResponse = { ok: true, schema };
      res.status(200).json(body);
    } catch (error) {
      if (error instanceof NotionSchemaError) {
        res.status(error.httpStatus).json(apiErrorBody(error.code, error.message));
        return;
      }
      throw error;
    }
  });

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
