import express, { Request, Response, NextFunction } from "express";
import { db } from "../config/database.js";
import { rateLimiters } from "../middleware/rateLimit.middleware.js";
import { AppError } from "../middleware/errorHandler.js";
import { getFileAccess, hasFile } from "../services/document-file.service.js";

export const publicRouter = express.Router();

/** Never matches for a value that is no token. PostgreSQL refuses some of them. */
const tokenOf = (req: Request): string =>
  /^[\w-]{1,128}$/.exec(String(req.params.token))?.[0] ?? "";

/**
 * Fetch a publicly shared document via its token
 */
publicRouter.get(
  "/documents/:token",
  rateLimiters.public,
  async (req: Request, res: Response, next: NextFunction) => {
    res.set("Cache-Control", "no-store");
    try {
      const document = await db.document.findUnique({
        where: {
          sharingToken: tokenOf(req),
          isPublic: true,
          status: { not: "DELETED" },
        },
        select: {
          filename: true,
          status: true,
          pageCount: true,
          chunkCount: true,
          sharedAt: true,
          shareIncludesFile: true,
          sizeBytes: true,
          mimeType: true,
          createdAt: true,
          updatedAt: true,
          indexedAt: true,
          organization: {
            select: {
              name: true,
            },
          },
        },
      });
      if (!document || !document.sharedAt) {
        return res
          .status(404)
          .json({ error: "Shared document not found or link expired" });
      }
      // Flatten org name into the response
      const { organization, shareIncludesFile, ...docFields } = document;
      res.json({
        document: {
          ...docFields,
          workspaceName: organization.name,
          includesFile: shareIncludesFile && hasFile(document),
        },
      });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * A short-lived URL of the shared file. Links made before files could be
 * shared promised to show only details, so they answer 404 here.
 */
publicRouter.get(
  "/documents/:token/file",
  rateLimiters.public,
  async (req: Request, res: Response, next: NextFunction) => {
    res.set("Cache-Control", "no-store");
    try {
      const document = await db.document.findUnique({
        where: {
          sharingToken: tokenOf(req),
          isPublic: true,
          shareIncludesFile: true,
        },
        select: {
          status: true,
          filename: true,
          mimeType: true,
          storageKey: true,
        },
      });
      if (!document || !hasFile(document)) {
        throw new AppError(404, "This file is no longer shared", "NOT_FOUND");
      }
      res.json(
        await getFileAccess(document, { download: req.query.download === "1" }),
      );
    } catch (error) {
      next(error);
    }
  },
);
