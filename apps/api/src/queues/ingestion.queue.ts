import { Queue } from "bullmq";
import { getRedisConnectionOptions } from "../config/redis.js";
import { logger } from "../utils/logger.js";

export const INGESTION_QUEUE_NAME = "document-ingestion";

const ENQUEUE_TIMEOUT_MS = 5_000;

export interface IngestionJob {
  documentId: string;
  tenantId: string;
  storageKey: string;
}

export const ingestionQueue = new Queue<IngestionJob>(INGESTION_QUEUE_NAME, {
  // Without an offline queue, commands fail at once when Redis goes away
  connection: { ...getRedisConnectionOptions(), enableOfflineQueue: false },
  defaultJobOptions: {
    attempts: 3,
    backoff: {
      type: "exponential",
      delay: 2000,
    },
    removeOnComplete: {
      age: 24 * 3600,
    },
    removeOnFail: {
      age: 7 * 24 * 3600,
    },
  },
});

ingestionQueue.on("error", (err) => {
  logger.error({ err }, "BullMQ Ingestion Queue Error");
});

/**
 * Throws within a few seconds when Redis is down. BullMQ alone would wait
 * forever if Redis was never reachable. Should the job still arrive later, the
 * worker skips it unless the document is PROCESSING.
 */
export const enqueueDocumentProcessing = async (payload: IngestionJob) => {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error("Timed out adding the document to the queue")),
      ENQUEUE_TIMEOUT_MS,
    );
  });
  try {
    await Promise.race([
      // No job id of our own: BullMQ ignores an id it still knows, so retrying
      // a document whose job failed in the last 7 days would do nothing
      ingestionQueue.add("process-document", payload),
      timeout,
    ]);
  } finally {
    clearTimeout(timer);
  }
};
