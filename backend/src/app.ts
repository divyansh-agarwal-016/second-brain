import cors from "cors";
import type { z } from "zod";
import express, { type Express, type Response } from "express";
import rateLimit from "express-rate-limit";
import {
  createPageRequestSchema,
  duplicateCheckRequestSchema,
  ErrorCode,
  RATE_LIMIT_MAX,
  RATE_LIMIT_WINDOW_MS,
  SERVICE_NAME,
  SERVICE_VERSION,
  type CreatePageResponse,
  type DuplicateCheckResponse,
  type HealthResponse,
  type NotionSchemaResponse,
  type PingResponse,
  type YouTubeOEmbedResponse,
} from "@sbc/shared";
import { requireToken } from "./middleware/auth";
import { errorHandler, notFoundHandler, REQUEST_BODY_LIMIT_KB } from "./middleware/error-handler";
import { createNotionClient, type NotionClient } from "./services/notion/notion-client";
import { checkDuplicate, DuplicatePageError } from "./services/notion/notion-duplicates";
import { createContentPage } from "./services/notion/notion-pages";
import {
  fetchContentLibrarySchema,
  normaliseNotionId,
  NotionServiceError,
  type SchemaTarget,
} from "./services/notion/notion-schema";
import { fetchYouTubeOEmbed } from "./services/youtube-oembed";
import { apiErrorBody } from "./utils/api-error";

/** "field: message." for each Zod issue, and "Unexpected field: x." for extra keys. */
function describeIssues(issues: readonly z.core.$ZodIssue[]): string {
  return issues
    .map((issue) => {
      if (issue.code === "unrecognized_keys") {
        return `Unexpected field${issue.keys.length > 1 ? "s" : ""}: ${issue.keys.join(", ")}.`;
      }
      const field = issue.path.map(String).join(".");
      return field ? `${field}: ${issue.message}.` : `${issue.message}.`;
    })
    .join(" ");
}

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
  /** Web origins allowed by CORS in addition to browser extensions. */
  corsOrigins?: readonly string[] | undefined;
  /** Reverse proxies in front of the backend, for the client's address. */
  trustProxy?: number | false | undefined;
}

/** Chrome and Firefox extension pages and background scripts. */
const EXTENSION_ORIGIN = /^(chrome-extension|moz-extension):\/\/[a-z0-9-]+$/i;

export function createApp({
  apiToken,
  version = SERVICE_VERSION,
  notion = {},
  corsOrigins = [],
  trustProxy = false,
}: CreateAppOptions): Express {
  if (!apiToken) {
    throw new Error("createApp requires a non-empty API token.");
  }

  const app = express();
  app.disable("x-powered-by");
  // Behind a host's reverse proxy every request arrives from the proxy; with
  // the hop count set, rate limiting uses each client's own address instead.
  app.set("trust proxy", trustProxy);

  // The x-api-token check is the security boundary: extension origins cannot
  // be listed in advance (Firefox's are random per install), and extensions
  // with host access are not bound by CORS anyway. CORS only decides which
  // web pages may read responses: extension origins plus CORS_ORIGINS, never
  // an arbitrary website.
  const allowedOrigins = new Set(corsOrigins);
  app.use(
    cors({
      origin: (origin, callback) => {
        callback(null, !origin || EXTENSION_ORIGIN.test(origin) || allowedOrigins.has(origin));
      },
      allowedHeaders: ["content-type", "x-api-token"],
      methods: ["GET", "POST"],
      maxAge: 600,
    }),
  );
  app.use((_req, res, next) => {
    res.set("X-Content-Type-Options", "nosniff");
    next();
  });
  app.use(express.json({ limit: `${REQUEST_BODY_LIMIT_KB}kb` }));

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

  app.use("/api", apiLimiter, requireToken(apiToken), (_req, res, next) => {
    // API responses carry Notion data; never keep them in a cache.
    res.set("Cache-Control", "no-store");
    next();
  });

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

  /**
   * Checks the Notion settings and builds a client. On a configuration
   * problem it sends 503 NOTION_ERROR and returns null, without contacting
   * Notion.
   */
  function notionContext(
    res: Response,
  ): { client: NotionClient; target: SchemaTarget } | null {
    const configError = (message: string) => {
      res.status(503).json(apiErrorBody(ErrorCode.NOTION_ERROR, message));
      return null;
    };

    const missing = [
      notion.token ? null : "NOTION_TOKEN",
      notion.databaseId ? null : "NOTION_DATABASE_ID",
    ].filter((name): name is string => name !== null);

    if (missing.length > 0) {
      return configError(
        `Notion is not configured. Set ${missing.join(" and ")} in the backend's environment variables (backend/.env when running locally) and restart the backend.`,
      );
    }

    const databaseId = normaliseNotionId(notion.databaseId!);
    if (!databaseId) {
      return configError("NOTION_DATABASE_ID is not a valid Notion database ID or URL.");
    }

    let dataSourceId: string | null = null;
    if (notion.dataSourceId) {
      dataSourceId = normaliseNotionId(notion.dataSourceId);
      if (!dataSourceId) {
        return configError("NOTION_DATA_SOURCE_ID is not a valid Notion ID.");
      }
    }

    const client = createNotionClient({
      token: notion.token!,
      ...(notion.fetchImpl ? { fetchImpl: notion.fetchImpl } : {}),
    });

    return { client, target: { databaseId, dataSourceId } };
  }

  function sendNotionError(res: Response, error: unknown): void {
    if (error instanceof DuplicatePageError) {
      res
        .status(error.httpStatus)
        .json(apiErrorBody(error.code, error.message, error.existingPage));
      return;
    }
    if (error instanceof NotionServiceError) {
      res.status(error.httpStatus).json(apiErrorBody(error.code, error.message));
      return;
    }
    throw error;
  }

  // Read-only: GET requests to Notion only. Nothing is created or changed.
  app.get("/api/notion/schema", async (_req, res) => {
    const context = notionContext(res);
    if (!context) return;

    try {
      const schema = await fetchContentLibrarySchema(context.client, context.target);
      const body: NotionSchemaResponse = { ok: true, schema };
      res.status(200).json(body);
    } catch (error) {
      sendNotionError(res, error);
    }
  });

  // Read-only: is this link already in the Content Library? Queries Notion;
  // never creates or changes anything.
  app.post("/api/check-duplicate", async (req, res) => {
    const parsed = duplicateCheckRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res
        .status(400)
        .json(
          apiErrorBody(
            ErrorCode.VALIDATION,
            `Invalid duplicate check. ${describeIssues(parsed.error.issues)}`,
          ),
        );
      return;
    }

    const context = notionContext(res);
    if (!context) return;

    try {
      const { normalizedUrl, matches } = await checkDuplicate(
        context.client,
        context.target,
        parsed.data.url,
      );
      const body: DuplicateCheckResponse =
        matches.length > 0
          ? {
              ok: true,
              isDuplicate: true,
              normalizedUrl,
              page: matches[0]!,
              matchCount: matches.length,
            }
          : { ok: true, isDuplicate: false, normalizedUrl };
      res.status(200).json(body);
    } catch (error) {
      sendNotionError(res, error);
    }
  });

  // Creates one new Content Library page. Never updates an existing page.
  app.post("/api/pages", async (req, res) => {
    const parsed = createPageRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res
        .status(400)
        .json(
          apiErrorBody(
            ErrorCode.VALIDATION,
            `Invalid page details. ${describeIssues(parsed.error.issues)}`,
          ),
        );
      return;
    }

    const context = notionContext(res);
    if (!context) return;

    try {
      const page = await createContentPage(context.client, context.target, parsed.data);
      const body: CreatePageResponse = { ok: true, created: true, page };
      res.status(201).json(body);
    } catch (error) {
      sendNotionError(res, error);
    }
  });

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
