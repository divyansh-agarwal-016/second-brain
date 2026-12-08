import { fileURLToPath } from "node:url";
import { config } from "dotenv";
import { createApp } from "./app";
import { apiTokenWarning, loadEnv } from "./config/env";

// Load backend/.env if it exists. Both src/server.ts (development, run by tsx)
// and dist/server.js (the production build) sit one folder below backend/.
// Variables already set by the host take precedence over the file.
config({
  path: fileURLToPath(new URL("../.env", import.meta.url)),
  quiet: true,
});

function main(): void {
  const env = loadEnv();
  const app = createApp({
    apiToken: env.API_TOKEN,
    notion: {
      token: env.NOTION_TOKEN,
      databaseId: env.NOTION_DATABASE_ID,
      dataSourceId: env.NOTION_DATA_SOURCE_ID,
    },
    corsOrigins: env.CORS_ORIGINS,
    trustProxy: env.TRUST_PROXY,
  });

  const warning = apiTokenWarning(env.API_TOKEN);
  if (warning) {
    console.warn(warning);
  }

  const server = app.listen(env.PORT, () => {
    console.log(`Second Brain Capture API listening on port ${env.PORT}`);
    console.log(`Health check: GET /health (locally http://localhost:${env.PORT}/health)`);
  });

  // Hosts send SIGTERM before replacing or stopping the instance and wait
  // about 30 s. Stop accepting connections, let in-flight requests finish,
  // and exit anyway after 10 s if a connection stays open.
  const SHUTDOWN_GRACE_MS = 10_000;
  let shuttingDown = false;
  const shutdown = (signal: string): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`${signal} received, shutting down.`);
    server.close(() => process.exit(0));
    server.closeIdleConnections();
    setTimeout(() => {
      console.warn("Shutdown grace period over; exiting with connections still open.");
      process.exit(0);
    }, SHUTDOWN_GRACE_MS).unref();
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
