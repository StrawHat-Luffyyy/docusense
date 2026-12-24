import { db } from "../config/database.js";
import { logger } from "../utils/logger.js";
import { s3Service } from "./s3.service.js";

/** An upload link lives for 10 minutes, so no upload is still running by then */
const ABANDONED_AFTER_MS = 24 * 60 * 60 * 1000;
const MAX_PER_RUN = 20;

/**
 * Removes this tenant's documents whose upload never finished. Never throws,
 * because it runs on the side of another request.
 *
 * Deleting the row is what decides: it only works while the document is still
 * PENDING, and /process has to move it out of PENDING before it starts. So only
 * one of the two can win, and the file is removed only after we did. A PENDING
 * document was never processed, so it has no chunks or vectors.
 */
export async function removeAbandonedUploads(tenantId: string): Promise<void> {
  const abandoned = {
    organizationId: tenantId,
    status: "PENDING" as const,
    createdAt: { lt: new Date(Date.now() - ABANDONED_AFTER_MS) },
  };
  try {
    const documents = await db.document.findMany({
      where: abandoned,
      take: MAX_PER_RUN,
      select: { id: true, storageKey: true },
    });
    for (const { id, storageKey } of documents) {
      const isRemoved = await db.$transaction(async (tx) => {
        const { count } = await tx.document.deleteMany({
          where: { ...abandoned, id },
        });
        if (count === 0) return false;
        await tx.tenantUsage.updateMany({
          where: { tenantId, documentCount: { gt: 0 } },
          data: { documentCount: { decrement: 1 } },
        });
        return true;
      });
      if (!isRemoved) continue;
      logger.info({ documentId: id, tenantId }, "Abandoned upload removed");
      // The file may never have arrived. Deleting a missing one is no error.
      await s3Service.deleteObject(storageKey).catch((err) => {
        logger.error(
          { err, documentId: id, storageKey },
          "Failed to delete the file of an abandoned upload",
        );
      });
    }
  } catch (err) {
    logger.error({ err, tenantId }, "Removing abandoned uploads failed");
  }
}
