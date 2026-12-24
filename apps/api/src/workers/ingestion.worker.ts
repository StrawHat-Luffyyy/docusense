import { Worker } from "bullmq";
import { db } from "../config/database.js";
import { getRedisConnectionOptions } from "../config/redis.js";
import { logger } from "../utils/logger.js";
import {
  INGESTION_QUEUE_NAME,
  type IngestionJob,
} from "../queues/ingestion.queue.js";
import { markFailed, processDocument } from "./process-document.js";

const worker = new Worker<IngestionJob>(INGESTION_QUEUE_NAME, processDocument, {
  connection: getRedisConnectionOptions(),
  // Each job may hold a 50 MB file in memory
  concurrency: 2,
  // Parsing a large PDF can block the process for longer than the default 30s,
  // and the job would then be handed out a second time
  lockDuration: 120_000,
});

worker.on("ready", () => {
  logger.info(`Worker listening for jobs on queue: ${INGESTION_QUEUE_NAME}`);
});

worker.on("error", (err) => {
  logger.error({ err }, "Ingestion worker error");
});

worker.on("failed", async (job) => {
  // BullMQ gave up without calling processDocument: the worker died repeatedly
  if (job?.deferredFailure) await markFailed(job.data.documentId);
});

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info(`${signal} received, finishing running jobs...`);
  try {
    await worker.close();
    await db.$disconnect();
    process.exit(0);
  } catch (err) {
    logger.error({ err }, "Worker shutdown failed");
    process.exit(1);
  }
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
