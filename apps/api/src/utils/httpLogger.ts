import { pinoHttp } from "pino-http";
import { logger } from "./logger.js";

/** Path without the query string, and without the token of a public link. */
export function safePath(url = ""): string {
  return url
    .split("?")[0]
    .replace(/(\/public\/documents\/)[^/]+/i, "$1[redacted]");
}

/**
 * Request logging. Headers are an allowlist: Authorization, Cookie,
 * svix-signature and Referer (which can hold a sharing token) never get in.
 */
export const httpLogger = pinoHttp({
  logger,
  genReqId: (req) => req.headers["x-correlation-id"] as string,
  wrapSerializers: false,
  serializers: {
    req: (req) => ({
      id: req.id,
      method: req.method,
      url: safePath(req.originalUrl ?? req.url),
      userAgent: req.headers["user-agent"],
      contentLength: req.headers["content-length"],
      remoteAddress: req.ip ?? req.socket?.remoteAddress,
    }),
    res: (res) => ({ statusCode: res.statusCode }),
  },
});
