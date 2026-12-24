import type { Job } from "bullmq";
import { db } from "../config/database.js";
import type { IngestionJob } from "../queues/ingestion.queue.js";
import { chunkingService } from "../services/chunking.service.js";
import { embeddingService } from "../services/embedding.service.js";
import { DocumentError, extractText } from "../services/extract.service.js";
import {
  FILE_MISSING_MESSAGE,
  FILE_TYPES,
  MAX_FILE_BYTES,
} from "../services/extract.types.js";
import { pineconeService } from "../services/pinecone.service.js";
import { s3Service } from "../services/s3.service.js";
import { readQuotaRefusal } from "../utils/gemini-quota.js";
import { logger } from "../utils/logger.js";

/** Roughly 1,300 full pages of text */
export const MAX_CHUNKS = 5_000;
/**
 * More than MAX_CHUNKS can hold. Checked first, because splitting blocks the
 * process: this much text takes about 6 seconds, 50 MB would take a minute.
 */
export const MAX_CHARACTERS = 6_000_000;

const TEMPORARY_FAILURE =
  "Processing failed because of a temporary problem. Please try again.";

const DAILY_LIMIT =
  "The AI service has reached its limit for today. Please try again tomorrow.";

const TOO_MUCH_TEXT =
  "This document has too much text. Split it into smaller files and upload them separately.";

/**
 * Chunk ids are derived from the document, so every attempt writes the same
 * ids. That also lets us find the vectors when the chunk rows are gone.
 */
const chunkId = (documentId: string, index: number) => `${documentId}_${index}`;

let lastRead: Promise<unknown> = Promise.resolve();

/**
 * Runs one read at a time. Reading takes the most memory of all steps, up to
 * 300 MB, and two at once do not fit into a server with 512 MB.
 */
function readAlone<T>(read: () => Promise<T>): Promise<T> {
  const result = lastRead.then(read);
  // Keeps only the end of the read, not the text of the whole document
  lastRead = result.then(
    () => {},
    () => {},
  );
  return result;
}

async function download(storageKey: string, mimeType: string): Promise<Buffer> {
  const tooLarge = "This file is larger than the 50 MB limit.";

  // The size in the database is only what the browser claimed
  const size = await s3Service.getObjectSize(storageKey);
  if (size === null) throw new DocumentError(FILE_MISSING_MESSAGE);
  if (size > MAX_FILE_BYTES) throw new DocumentError(tooLarge);
  // A character takes at most 3 bytes, so this is too much without looking
  if (mimeType === FILE_TYPES.txt && size > 3 * MAX_CHARACTERS) {
    throw new DocumentError(TOO_MUCH_TEXT);
  }

  const file = await s3Service.getObjectBuffer(storageKey);
  // The upload link stays valid for a while, so the file may have changed
  if (file.length > MAX_FILE_BYTES) throw new DocumentError(tooLarge);
  return file;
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
 * Turns an uploaded file into searchable chunks. Safe to run again after a
 * failure at any point.
 *
 * Deleting: the delete route sets the status to DELETED before it removes
 * anything, and we only finish a document that is still PROCESSING. So either
 * the route sees all of our vectors, or we notice and remove them here.
 */
export async function processDocument(job: Job<IngestionJob>): Promise<void> {
  const { documentId, tenantId, storageKey } = job.data;

  const findDocument = () =>
    db.document.findFirst({
      where: { id: documentId, organizationId: tenantId },
      select: { status: true, mimeType: true },
    });
  const getStatus = async () => (await findDocument())?.status ?? "DELETED";

  const cleanUpDeleted = async () => {
    const ids = Array.from({ length: MAX_CHUNKS }, (_, i) =>
      chunkId(documentId, i),
    );
    await pineconeService.deleteDocumentVectors(tenantId, documentId, ids);
    logger.info({ documentId }, "Document was deleted, processing stopped");
  };

  const document = await findDocument();
  if (!document || document.status === "DELETED") return cleanUpDeleted();
  if (document.status !== "PROCESSING") {
    logger.info(
      { documentId, status: document.status },
      "Nothing to process, job skipped",
    );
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

    const { pages, hasPageNumbers } = await readAlone(async () =>
      extractText(
        await download(storageKey, document.mimeType),
        document.mimeType,
      ),
    );
    const characters = pages.reduce((sum, page) => sum + page.length, 0);
    if (characters > MAX_CHARACTERS) {
      throw new DocumentError(TOO_MUCH_TEXT);
    }

    const chunks = (
      await chunkingService.splitPages(pages, { hasPageNumbers })
    ).map((chunk, index) => ({
      id: chunkId(documentId, index),
      documentId,
      chunkIndex: index,
      ...chunk,
    }));
    if (chunks.length === 0) {
      throw new DocumentError(
        document.mimeType === FILE_TYPES.pdf
          ? "No readable text was found. Scanned PDFs without a text layer are not supported."
          : "No readable text was found in this file.",
      );
    }
    if (chunks.length > MAX_CHUNKS) {
      throw new DocumentError(TOO_MUCH_TEXT);
    }

    const embeddings = await embeddingService.createEmbeddings(
      chunks.map((chunk) => chunk.content),
      "RETRIEVAL_DOCUMENT",
      // A long document takes minutes, so do not finish one nobody wants
      async () => {
        const status = await getStatus().catch(() => "UNKNOWN");
        if (status === "DELETED") throw new Error("Document was deleted");
      },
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
        pageCount: hasPageNumbers ? pages.length : null,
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
  } catch (cause) {
    // A delete in the middle of a step also surfaces as an error
    const currentStatus = await getStatus().catch(() => "UNKNOWN");
    if (currentStatus === "DELETED") return cleanUpDeleted();
    logger.error(
      { err: cause, documentId, attempt: job.attemptsMade + 1 },
      "Document processing failed",
    );
    const error = readQuotaRefusal(cause)?.isDaily
      ? new DocumentError(DAILY_LIMIT)
      : cause;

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
