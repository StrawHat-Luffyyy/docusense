import { db } from "../config/database.js";
import { findQueuedDocumentIds } from "../queues/ingestion.queue.js";
import { logger } from "../utils/logger.js";
import { UPLOAD_PREFIX } from "./extract.types.js";
import { s3Service } from "./s3.service.js";

/** Longer than /process needs from claiming a document to adding its job */
const CHECK_AFTER_MS = 10 * 60 * 1000;

/**
 * Fails this tenant's documents that are PROCESSING although no job exists for
 * them, so that people can try again. It happens when Redis loses its data, or
 * when the API stops between claiming a document and adding its job.
 *
 * Never throws, because it runs on the side of another request. While the
 * queue cannot be asked, nothing changes.
 */
export async function failLostDocuments(tenantId: string): Promise<void> {
  try {
    const processing = {
      organizationId: tenantId,
      status: "PROCESSING" as const,
      updatedAt: { lt: new Date(Date.now() - CHECK_AFTER_MS) },
    };
    const documents = await db.document.findMany({
      where: processing,
      select: { id: true, storageKey: true },
    });
    if (documents.length === 0) return;

    const queued = await findQueuedDocumentIds();
    for (const { id, storageKey } of documents) {
      if (queued.has(id)) {
        // Waits its turn: look again in 10 minutes, not at every request
        await db.document.updateMany({
          where: { ...processing, id },
          data: { updatedAt: new Date() },
        });
        continue;
      }
      // The API may have stopped before it moved the uploaded file
      const uploadKey = UPLOAD_PREFIX + storageKey;
      const isMoved =
        (await s3Service.getObjectSize(storageKey)) !== null ||
        (await s3Service.getObjectSize(uploadKey)) === null;
      const { count } = await db.document.updateMany({
        where: { ...processing, id },
        data: {
          status: "FAILED",
          processingError: "Processing was interrupted. Please try again.",
          ...(!isMoved && { storageKey: uploadKey }),
        },
      });
      if (count > 0) logger.warn({ documentId: id }, "Job was lost");
    }
  } catch (err) {
    logger.error({ err, tenantId }, "Looking for lost documents failed");
  }
}
