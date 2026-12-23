/**
 * Indexes all finished documents again. Needed after changing the embedding
 * model, EMBEDDING_DIMENSIONS, or how text is extracted and split.
 *
 * Usage:
 *   npx tsx scripts/reindex-documents.ts         (only shows the count)
 *   npx tsx scripts/reindex-documents.ts --yes   (starts the work)
 *
 * Needs the same .env as the API and a running ingestion worker. A document
 * cannot be searched while it is being processed.
 */

import { db } from "../src/config/database.js";
import {
  enqueueDocumentProcessing,
  ingestionQueue,
} from "../src/queues/ingestion.queue.js";

async function reindexDocuments(): Promise<void> {
  const documents = await db.document.findMany({
    where: { status: "INDEXED" },
    select: { id: true, organizationId: true, storageKey: true },
  });
  console.log(`${documents.length} indexed documents found.`);

  if (!process.argv.includes("--yes")) {
    console.log("Nothing changed. Run again with --yes to index them again.");
    return;
  }

  for (const { id, organizationId, storageKey } of documents) {
    const { count } = await db.document.updateMany({
      where: { id, status: "INDEXED" },
      data: { status: "PROCESSING", processingError: null },
    });
    if (count === 0) continue; // deleted in the meantime
    try {
      await enqueueDocumentProcessing({
        documentId: id,
        tenantId: organizationId,
        storageKey,
      });
    } catch (error) {
      // Its old chunks are untouched, so it can go back to being searchable
      await db.document.updateMany({
        where: { id, status: "PROCESSING" },
        data: { status: "INDEXED" },
      });
      throw error;
    }
  }
  console.log("All documents are queued. The worker does the rest.");
}

try {
  await reindexDocuments();
} catch (error) {
  console.error("Stopped:", error);
  process.exitCode = 1;
} finally {
  await ingestionQueue.close();
  await db.$disconnect();
}
