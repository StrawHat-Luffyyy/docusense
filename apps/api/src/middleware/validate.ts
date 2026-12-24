import { RequestHandler } from "express";
import { z } from "zod";

/**
 * Validates and replaces req.body. The first issue's message is sent to the
 * client, so give schema rules readable messages.
 */
export function validateBody(schema: z.ZodType): RequestHandler {
  return (req, res, next) => {
    const result = schema.safeParse(req.body ?? {});
    if (!result.success) {
      res.status(400).json({
        error: result.error.issues[0]?.message ?? "Invalid request",
        code: "INVALID_REQUEST",
      });
      return;
    }
    req.body = result.data;
    next();
  };
}

/** PostgreSQL cannot store NUL characters. For use with zod's `overwrite`. */
export const withoutNul = (text: string) => text.replaceAll("\0", "");

/** Rejects the request unless the named route param is a UUID. */
export function validateUuidParam(name: string, error: string): RequestHandler {
  return (req, res, next) => {
    if (!z.uuid().safeParse(req.params[name]).success) {
      res.status(400).json({ error, code: "INVALID_REQUEST" });
      return;
    }
    next();
  };
}
