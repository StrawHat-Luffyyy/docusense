import express, { Request, Response, NextFunction } from "express";
import {
  requireAuth,
  injectTenantContext,
} from "../middleware/auth.middleware.js";
import { rateLimit } from "../middleware/rateLimit.middleware.js";
import { validateUuidParam } from "../middleware/validate.js";
import { AppError } from "../middleware/errorHandler.js";
import { db } from "../config/database.js";
import { getFileAccess, hasFile } from "../services/document-file.service.js";

export const documentFileRouter = express.Router();

/**
 * A short-lived URL of the document's file, for any member of the workspace.
 * With ?download=1 the browser saves the file instead of showing it.
 */
documentFileRouter.get(
  "/:id/file",
  requireAuth,
  injectTenantContext,
  rateLimit({ windowSec: 60, maxRequests: 120, prefix: "rl:file" }),
  validateUuidParam("id", "Invalid document ID"),
  async (req: Request, res: Response, next: NextFunction) => {
    res.set("Cache-Control", "no-store");
    try {
      const document = await db.document.findUnique({
        where: { id: req.params.id as string },
        select: {
          organizationId: true,
          status: true,
          filename: true,
          mimeType: true,
          storageKey: true,
        },
      });
      if (
        !document ||
        document.organizationId !== req.tenantId ||
        !hasFile(document)
      ) {
        throw new AppError(
          404,
          "This document is not available. It may have been deleted.",
          "NOT_FOUND",
        );
      }
      res.json(
        await getFileAccess(document, { download: req.query.download === "1" }),
      );
    } catch (error) {
      next(error);
    }
  },
);
