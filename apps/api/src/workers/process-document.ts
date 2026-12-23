import { UnrecoverableError, type Job } from "bullmq";
import { db } from "../config/database.js";
import type { IngestionJob } from "../queues/ingestion.queue.js";
import { chunkingService } from "../services/chunking.service.js";
import { embeddingService } from "../services/embedding.service.js";
import { extractPdfPages } from "../services/pdf.service.js";
import { pineconeService } from "../services/pinecone.service.js";
import { s3Service } from "../services/s3.service.js";
import { logger } from "../utils/logger.js";

const MAX_FILE_BYTES = 50 * 1024 * 1024;
/** Roughly 1,300 full pages of text */
export const MAX_CHUNKS = 5_000;

const TEMPORARY_FAILURE =
  "Processing failed because of a temporary problem. Please try again.";

/**
 * A problem with the file itself. It is not retried, and its message is shown
 * to the user.
 */
class DocumentError extends UnrecoverableError {}

/**
 * Chunk ids are derived from the document, so every attempt writes the same
 * ids. That also lets us find the vectors when the chunk rows are gone.
 */
const chunkId = (documentId: string, index: number) => `${documentId}_${index}`;

async function downloadPdf(storageKey: string): Promise<Buffer> {
  const tooLarge = "This file is larger than the 50 MB limit.";

  // The size in the database is only what the browser claimed
  const size = await s3Service.getObjectSize(storageKey);
  if (size === null) {
    throw new DocumentError(
      "The uploaded file could not be found. Please upload it again.",
    );
  }
  if (size > MAX_FILE_BYTES) throw new DocumentError(tooLarge);

  const file = await s3Service.getObjectBuffer(storageKey);
  // The upload link stays valid for a while, so the file may have changed
  if (file.length > MAX_FILE_BYTES) throw new DocumentError(tooLarge);
  // PDF readers accept the header anywhere in the first 1024 bytes
  if (!file.subarray(0, 1024).includes("%PDF-")) {
    throw new DocumentError("This file is not a valid PDF.");
  }
  return file;
}

async function readPages(file: Buffer): Promise<string[]> {
  try {
    return await extractPdfPages(file);
  } catch (error) {
    logger.warn({ err: error }, "PDF could not be parsed");
    throw new DocumentError(
      (error as Error)?.name === "PasswordException"
        ? "This PDF is password protected. Remove the password and upload it again."
        : "This PDF could not be read. The file may be damaged.",
    );
  }
}

/** Sets FAILED unless the document was deleted or finished in the meantime. */
export async function markFailed(
  documentId: string,
  processingError = TEMPORARY_FAILURE,
): Promise<void> {
  try {
    await db.document.updateMany({
      where: { id: documentId, status: "PROCESSING" },
      data: { status: "FAILED", processingError },
    });
  } catch (error) {
    logger.error({ err: error, documentId }, "Could not mark document failed");
  }
}

/**
 * Turns an uploaded PDF into searchable chunks. Safe to run again after a
 * failure at any point.
 *
 * Deleting: the delete route sets the status to DELETED before it removes
 * anything, and we only finish a document that is still PROCESSING. So either
 * the route sees all of our vectors, or we notice and remove them here.
 */
export async function processDocument(job: Job<IngestionJob>): Promise<void> {
  const { documentId, tenantId, storageKey } = job.data;

  const getStatus = async () => {
    const document = await db.document.findFirst({
      where: { id: documentId, organizationId: tenantId },
      select: { status: true },
    });
    return document?.status ?? "DELETED";
  };

  const cleanUpDeleted = async () => {
    const ids = Array.from({ length: MAX_CHUNKS }, (_, i) =>
      chunkId(documentId, i),
    );
    await pineconeService.deleteDocumentVectors(tenantId, documentId, ids);
    logger.info({ documentId }, "Document was deleted, processing stopped");
  };

  const status = await getStatus();
  if (status === "DELETED") return cleanUpDeleted();
  if (status !== "PROCESSING") {
    logger.info({ documentId, status }, "Nothing to process, job skipped");
    return;
  }

  try {
    // Leftovers of an earlier attempt. Vectors first: the rows know their ids.
    const oldChunks = await db.documentChunk.findMany({
      where: { documentId },
      select: { id: true },
    });
    await pineconeService.deleteDocumentVectors(
      tenantId,
      documentId,
      oldChunks.map((chunk) => chunk.id),
    );
    await db.documentChunk.deleteMany({ where: { documentId } });

    const pages = await readPages(await downloadPdf(storageKey));
    const chunks = (await chunkingService.splitPages(pages)).map(
      (chunk, index) => ({
        id: chunkId(documentId, index),
        documentId,
        chunkIndex: index,
        ...chunk,
      }),
    );
    if (chunks.length === 0) {
      throw new DocumentError(
        "No readable text was found. Scanned PDFs without a text layer are not supported.",
      );
    }
    if (chunks.length > MAX_CHUNKS) {
      throw new DocumentError(
        "This document has too much text. Split it into smaller files and upload them separately.",
      );
    }

    const embeddings = await embeddingService.createEmbeddings(
      chunks.map((chunk) => chunk.content),
      "RETRIEVAL_DOCUMENT",
    );
    if ((await getStatus()) === "DELETED") return await cleanUpDeleted();

    // Rows before vectors, so every vector can be found through its row
    await db.$transaction([
      db.documentChunk.deleteMany({ where: { documentId } }),
      db.documentChunk.createMany({ data: chunks }),
    ]);
    await pineconeService.upsertChunks(
      tenantId,
      documentId,
      chunks,
      embeddings,
    );

    const finished = await db.document.updateMany({
      where: { id: documentId, status: "PROCESSING" },
      data: {
        status: "INDEXED",
        processingError: null,
        pageCount: pages.length,
        wordCount: pages.join(" ").split(/\s+/).filter(Boolean).length,
        chunkCount: chunks.length,
        indexedAt: new Date(),
      },
    });
    if (finished.count === 0 && (await getStatus()) === "DELETED") {
      return await cleanUpDeleted();
    }
    logger.info(
      { documentId, chunks: chunks.length },
      "Document processing finished",
    );
  } catch (error) {
    logger.error(
      { err: error, documentId, attempt: job.attemptsMade + 1 },
      "Document processing failed",
    );
    // A delete in the middle of a step can also surface as an error
    const currentStatus = await getStatus().catch(() => "UNKNOWN");
    if (currentStatus === "DELETED") return cleanUpDeleted();

    // attemptsMade does not count the attempt that is running now
    const isLastAttempt = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
    if (error instanceof DocumentError) {
      await markFailed(documentId, error.message);
    } else if (isLastAttempt) {
      await markFailed(documentId);
    }
    throw error;
  }
}
