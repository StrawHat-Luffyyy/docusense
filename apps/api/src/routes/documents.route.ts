import express, { Request, Response, NextFunction } from "express";
import {
  requireAuth,
  injectTenantContext,
  requireRole,
} from "../middleware/auth.middleware.js";
import { validateBody, validateUuidParam } from "../middleware/validate.js";
import { removeAbandonedUploads } from "../services/abandoned-uploads.service.js";
import {
  FILE_MISSING_MESSAGE,
  FILE_TYPES,
  MAX_FILE_BYTES,
  UPLOAD_PREFIX,
} from "../services/extract.types.js";
import { displayName } from "../services/document-file.service.js";
import { failLostDocuments } from "../services/lost-documents.service.js";
import { s3Service } from "../services/s3.service.js";
import { usageService } from "../services/usage.service.js";
import { pineconeService } from "../services/pinecone.service.js";
import { db } from "../config/database.js";
import type { Prisma } from "../generated/prisma/client.js";
import { randomBytes, randomUUID } from "crypto";
import { z } from "zod";
import { enqueueDocumentProcessing } from "../queues/ingestion.queue.js";
import { rateLimiters } from "../middleware/rateLimit.middleware.js";
import { AppError } from "../middleware/errorHandler.js";
import { logger } from "../utils/logger.js";

export const documentsRouter = express.Router();

const DOCUMENT_LIMIT_MESSAGE = `Your workspace has used all ${usageService.DOCUMENT_LIMIT} documents for this month. You can add more next month.`;
const documentLimitReached = () =>
  new AppError(429, DOCUMENT_LIMIT_MESSAGE, "DOCUMENT_LIMIT");

const uploadInitSchema = z.object({
  filename: z
    .string("Filename is required")
    .trim()
    .min(1, "Filename is required")
    .max(255, "Filename is too long"),
  contentType: z.enum(
    Object.values(FILE_TYPES),
    "File type not supported. Upload a PDF, Word (.docx) or text (.txt) file.",
  ),
  sizeBytes: z
    .int("Valid file sizeBytes is required")
    .positive("Valid file sizeBytes is required")
    .max(MAX_FILE_BYTES, "File exceeds the 50 MB limit"),
});

const shareSchema = z.object({
  isPublic: z.boolean("isPublic must be true or false"),
});

const validateDocumentId = validateUuidParam("id", "Invalid document ID");

/**
 * Loads a document of this tenant. Anything else, including a document that is
 * being deleted, looks the same to the caller: it does not exist.
 */
async function findDocument(id: string, tenantId: string) {
  const document = await db.document.findUnique({ where: { id } });
  if (
    !document ||
    document.organizationId !== tenantId ||
    document.status === "DELETED"
  ) {
    throw new AppError(404, "Document not found", "NOT_FOUND");
  }
  return document;
}

documentsRouter.post(
  "/upload/init",
  requireAuth,
  injectTenantContext,
  rateLimiters.upload,
  validateBody(uploadInitSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { filename, contentType, sizeBytes } = req.body as z.infer<
        typeof uploadInitSchema
      >;
      const tenantId = req.tenantId!;
      if (!(await usageService.hasRoomForDocument(tenantId))) {
        throw documentLimitReached();
      }
      const documentId = randomUUID();
      // Only for the storage key. People see displayName().
      const sanitizedFilename = filename
        .replace(/[^a-zA-Z0-9.-]/g, "_")
        // Storage and browsers read "." and ".." as a path, not as a name
        .replace(/^\.+$/, "_");
      const storageKey = `${UPLOAD_PREFIX}${tenantId}/documents/${documentId}/${sanitizedFilename}`;

      const uploadUrl = await s3Service.createPresignedPutUrl(
        storageKey,
        contentType,
        sizeBytes,
      );

      await db.$transaction([
        db.document.create({
          data: {
            id: documentId,
            filename: displayName(filename),
            mimeType: contentType,
            sizeBytes,
            storageKey,
            status: "PENDING",
            organizationId: tenantId,
          },
        }),

        db.tenantUsage.upsert({
          where: { tenantId },
          update: {
            documentCount: { increment: 1 },
          },
          create: {
            tenantId,
            documentCount: 1,
            queryCount: 0,
          },
        }),
      ]);

      res.status(200).json({
        documentId,
        uploadUrl,
        storageKey,
        expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
      });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * Start processing an uploaded file, or try again after it failed
 */
documentsRouter.post(
  "/:id/process",
  requireAuth,
  injectTenantContext,
  rateLimiters.process,
  validateDocumentId,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const document = await findDocument(
        req.params.id as string,
        req.tenantId!,
      );
      const { id, storageKey } = document;
      const isUpload = storageKey.startsWith(UPLOAD_PREFIX);
      const finalKey = isUpload
        ? storageKey.slice(UPLOAD_PREFIX.length)
        : storageKey;
      // Only one request can move a document out of these states. The key is
      // part of it: when it changed, another request has moved the file.
      const startable: Prisma.DocumentWhereInput = {
        id,
        storageKey,
        status: { in: ["PENDING", "FAILED"] },
      };
      const alreadyStarted = new AppError(
        409,
        "Document is already processing or indexed",
        "ALREADY_PROCESSED",
      );
      if (document.status !== "PENDING" && document.status !== "FAILED") {
        throw alreadyStarted;
      }

      const storedSize = await s3Service.getObjectSize(storageKey);
      if (storedSize === null) {
        // A failed document shows why. A pending one may still be uploading.
        await db.document.updateMany({
          where: { id, status: "FAILED" },
          data: { processingError: FILE_MISSING_MESSAGE },
        });
        throw new AppError(400, FILE_MISSING_MESSAGE, "FILE_MISSING");
      }
      if (storedSize !== document.sizeBytes || storedSize > MAX_FILE_BYTES) {
        const error =
          "The uploaded file is not the size it should be. Please upload it again.";
        await db.document.updateMany({
          where: startable,
          data: { status: "FAILED", processingError: error },
        });
        await s3Service.deleteObject(storageKey);
        throw new AppError(400, error, "FILE_SIZE_MISMATCH");
      }

      const limitReached = documentLimitReached();
      try {
        const isClaimed = await db.$transaction(async (tx) => {
          const { count } = await tx.document.updateMany({
            where: startable,
            data: {
              status: "PROCESSING",
              processingError: null,
              storageKey: finalKey,
            },
          });
          if (count === 0) return false;
          // Only the first start of a document counts
          const first = await tx.document.updateMany({
            where: { id, countedAt: null },
            data: { countedAt: new Date() },
          });
          if (
            first.count > 0 &&
            !(await usageService.useDocument(tx, document.organizationId))
          ) {
            throw limitReached; // Undoes the claim
          }
          return true;
        });
        if (!isClaimed) throw alreadyStarted;
      } catch (error) {
        if (error === limitReached) {
          await db.document.updateMany({
            where: startable,
            data: { status: "FAILED", processingError: DOCUMENT_LIMIT_MESSAGE },
          });
        }
        throw error;
      }

      let isCopied = false;
      try {
        // Only after the claim: a second request could copy a replaced file
        if (isUpload) {
          await s3Service.copyObject(storageKey, finalKey);
          // Now, because nothing knows this key any more after a failure below
          await s3Service.deleteObject(storageKey).catch((err) => {
            logger.warn({ err, documentId: id }, "Upload was not removed");
          });
        }
        isCopied = true;
        const isKept = await db.document.count({
          where: { id, status: "PROCESSING" },
        });
        if (!isKept) {
          // Deleted meanwhile, maybe before the copy was there to be removed
          await s3Service.deleteObject(finalKey);
          throw new AppError(404, "Document not found", "NOT_FOUND");
        }
        await enqueueDocumentProcessing({
          documentId: id,
          tenantId: document.organizationId,
          storageKey: finalKey,
        });
      } catch (error) {
        if (error instanceof AppError) throw error;
        logger.error({ err: error, documentId: id }, "Failed to enqueue");
        await db.document.updateMany({
          where: { id, status: "PROCESSING" },
          data: {
            status: "FAILED",
            processingError: "Processing could not be started. Please retry.",
            ...(!isCopied && { storageKey }),
          },
        });
        throw new AppError(503, "Queue unavailable", "QUEUE_UNAVAILABLE");
      }

      res.status(202).json({
        status: "queued",
        message: "Document ingestion started in the background.",
      });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * Toggle document sharing and generate/revoke access tokens
 */
documentsRouter.patch(
  "/:id/share",
  requireAuth,
  injectTenantContext,
  requireRole(["ADMIN", "OWNER"]),
  rateLimiters.mutation,
  validateDocumentId,
  validateBody(shareSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { isPublic } = req.body as z.infer<typeof shareSchema>;
      const document = await findDocument(
        req.params.id as string,
        req.tenantId!,
      );

      let sharingToken = document.sharingToken;
      let sharedAt = document.sharedAt;
      if (isPublic) {
        if (!sharingToken) {
          sharingToken = randomBytes(32).toString("hex");
          sharedAt = new Date();
        }
      } else {
        // Wipe them out if the user revokes public access
        sharingToken = null;
        sharedAt = null;
      }
      const { count } = await db.document.updateMany({
        // Otherwise a parallel request could bring a revoked link back
        where: {
          id: document.id,
          sharingToken: document.sharingToken,
          status: { not: "DELETED" },
        },
        data: {
          isPublic,
          sharingToken,
          sharedAt,
          // An older link shows only details until someone shares again
          shareIncludesFile: isPublic,
        },
      });
      if (count === 0) {
        throw new AppError(
          409,
          "This document was changed at the same moment. Please try again.",
          "CONFLICT",
        );
      }
      res.json({
        message: isPublic ? "Public link generated" : "Public access revoked",
        document: {
          id: document.id,
          isPublic,
          sharingToken,
          shareIncludesFile: isPublic,
        },
      });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * Fetch all documents for the authenticated tenant
 */
documentsRouter.get(
  "/",
  requireAuth,
  injectTenantContext,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const tenantId = req.tenantId!;
      await removeAbandonedUploads(tenantId);
      // Not awaited: it asks the queue, which can be slow or away
      void failLostDocuments(tenantId);

      const documents = await db.document.findMany({
        where: { organizationId: tenantId, status: { not: "DELETED" } },
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          filename: true,
          status: true,
          processingError: true,
          isPublic: true,
          sharingToken: true,
          shareIncludesFile: true,
          pageCount: true,
          wordCount: true,
          chunkCount: true,
          sizeBytes: true,
          mimeType: true,
          indexedAt: true,
          createdAt: true,
          updatedAt: true,
        },
      });

      res.json({ documents });
    } catch (error) {
      next(error);
    }
  },
);
/**
 * Delete a document, its S3 object, Pinecone vectors, and decrement tenant usage.
 *
 * Ordering:
 *   1. Mark the row DELETED. A running ingestion then stops and removes the
 *      vectors it wrote, and one that already finished has all its chunk rows.
 *   2. Delete vectors from Pinecone (mandatory, a failure aborts the operation)
 *   3. Delete S3 object (best-effort, orphaned files are acceptable)
 *   4. Delete DB rows in a transaction (cascades to DocumentChunk)
 *
 * Pinecone deletion is NOT best-effort: leaving orphaned vectors would cause
 * stale results in future searches. Every step can be repeated, so a document
 * left in DELETED by a crash can be deleted again.
 */
documentsRouter.delete(
  "/:id",
  requireAuth,
  injectTenantContext,
  requireRole(["ADMIN", "OWNER"]),
  rateLimiters.mutation,
  validateDocumentId,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = req.params.id as string;
      const tenantId = req.tenantId!;

      const document = await db.document.findUnique({ where: { id } });
      if (!document || document.organizationId !== tenantId) {
        throw new AppError(404, "Document not found", "NOT_FOUND");
      }

      // 1. Stop ingestion before looking up chunks
      await db.document.updateMany({
        where: { id },
        data: { status: "DELETED" },
      });
      // Starting the processing moves the file, so look only now where it is
      const { storageKey } =
        (await db.document.findUnique({
          where: { id },
          select: { storageKey: true },
        })) ?? document;

      // 2. Delete vectors from Pinecone (mandatory, abort on failure)
      try {
        const chunks = await db.documentChunk.findMany({
          where: { documentId: id },
          select: { id: true },
        });
        if (chunks.length > 0) {
          await pineconeService.deleteDocumentVectors(
            tenantId,
            id,
            chunks.map((c) => c.id),
          );
        }
      } catch (error) {
        // Show the document again so the user can retry. Its ingestion, if one
        // was running, has stopped by now.
        await db.document.updateMany({
          where: { id, status: "DELETED" },
          data: {
            // It has chunks, so it was processed since if it was PENDING before
            status: ["PENDING", "PROCESSING"].includes(document.status)
              ? "FAILED"
              : document.status,
          },
        });
        throw error;
      }

      // 3. Best-effort S3 cleanup, does not block DB deletion if this fails.
      // The upload is still there if a crash or an error stopped /process.
      const keys = storageKey.startsWith(UPLOAD_PREFIX)
        ? [storageKey]
        : [storageKey, UPLOAD_PREFIX + storageKey];
      for (const key of keys) {
        try {
          await s3Service.deleteObject(key);
        } catch (s3Error) {
          logger.error(
            { err: s3Error, documentId: id, storageKey: key },
            "Failed to delete S3 object, continuing with DB deletion",
          );
        }
      }

      // 4. Delete DB rows. Only the request that removed the row changes usage
      await db.$transaction(async (tx) => {
        const { count } = await tx.document.deleteMany({ where: { id } });
        if (count === 0) return;
        await tx.tenantUsage.updateMany({
          where: { tenantId, documentCount: { gt: 0 } },
          data: { documentCount: { decrement: 1 } },
        });
      });

      res.status(200).json({ message: "Document deleted" });
    } catch (error) {
      next(error);
    }
  },
);
