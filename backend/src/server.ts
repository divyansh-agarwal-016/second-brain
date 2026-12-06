import { createApp } from "./app";
import { loadEnv } from "./config/env";

function main(): void {
  const env = loadEnv();
  const app = createApp({ apiToken: env.API_TOKEN });

  const server = app.listen(env.PORT, () => {
    console.log(`Second Brain Capture API listening on http://localhost:${env.PORT}`);
    console.log(`Health check: http://localhost:${env.PORT}/health`);
  });

  const shutdown = (signal: string): void => {
    console.log(`${signal} received, shutting down.`);
    server.close(() => process.exit(0));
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
