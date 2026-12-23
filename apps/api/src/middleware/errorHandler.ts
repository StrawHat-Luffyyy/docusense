import { Request, Response, NextFunction } from "express";
import { logger } from "../utils/logger.js";

export class AppError extends Error {
  constructor(
    public statusCode: number,
    message: string,
    public code?: string,
  ) {
    super(message);
  }
}

/** Client errors raised by Express and its body parser, e.g. malformed JSON. */
const HTTP_ERROR_MESSAGES: Record<number, string> = {
  400: "Malformed request",
  413: "Request body is too large",
  415: "Unsupported content type",
};

function toClientError(err: any): {
  status: number;
  error: string;
  code?: string;
} {
  if (err instanceof AppError && err.statusCode < 500) {
    return { status: err.statusCode, error: err.message, code: err.code };
  }
  // Only errors made by http-errors carry `expose`. Other libraries also set
  // `status`, but there it describes an upstream call, not this request.
  // A path like /%F0 cannot be decoded: Express reports that as a URIError.
  const isRequestError = err?.expose === true || err instanceof URIError;
  if (isRequestError && err.status >= 400 && err.status < 500) {
    return {
      status: err.status,
      error: HTTP_ERROR_MESSAGES[err.status] ?? "Invalid request",
      code: "INVALID_REQUEST",
    };
  }
  // Never send the message of a 5xx: it can hold hosts, keys or SQL
  const status = err instanceof AppError ? err.statusCode : 500;
  return {
    status,
    error:
      status === 503
        ? "Service temporarily unavailable. Please try again shortly."
        : "Something went wrong. Please try again.",
    code: (err instanceof AppError && err.code) || "INTERNAL_ERROR",
  };
}

export const errorHandler = (
  err: unknown,
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  const { status, error, code } = toClientError(err);
  // The body parser attaches the whole request, up to 1 MB and maybe private
  if (err instanceof Error && "body" in err) delete err.body;

  logger[status >= 500 ? "error" : "warn"](
    { err, status, correlationId: req.headers["x-correlation-id"] },
    "Request Error",
  );
  // A started response cannot be changed: let Express close the connection
  if (res.headersSent) return next(err);
  res.status(status).json({ error, ...(code && { code }) });
};
