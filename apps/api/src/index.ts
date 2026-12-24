import { env } from "./config/env.js";
import { createApp } from "./app.js";
import { db } from "./config/database.js";
import { redis } from "./config/redis.js";
import { ingestionQueue } from "./queues/ingestion.queue.js";
import { logger } from "./utils/logger.js";

const SHUTDOWN_TIMEOUT_MS = 10_000;

// The rate limiter only uses a ready connection. Errors are logged in config/redis.ts
redis.connect().catch(() => {});

const server = createApp().listen(env.PORT, (error) => {
  if (error) {
    logger.fatal({ err: error }, "API server failed to start");
    process.exit(1);
  }
  logger.info(`API server listening on port ${env.PORT}`);
});

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, "Shutting down API server");

  // Streams still open after the timeout are cut off
  setTimeout(() => process.exit(0), SHUTDOWN_TIMEOUT_MS).unref();
  await new Promise((resolve) => server.close(resolve));
  await Promise.allSettled([
    ingestionQueue.close(),
    redis.quit(),
    db.$disconnect(),
  ]);
  process.exit(0);
}

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
