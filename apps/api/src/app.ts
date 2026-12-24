import express, { Request, Response } from "express";
import helmet from "helmet";
import cors from "cors";
import { randomUUID } from "crypto";
import { clerkMiddleware } from "@clerk/express";

import { env, allowedOrigins } from "./config/env.js";
import { logger } from "./utils/logger.js";
import { httpLogger } from "./utils/httpLogger.js";
import { errorHandler } from "./middleware/errorHandler.js";
import { db } from "./config/database.js";
import { redis } from "./config/redis.js";
import { webhookRouter } from "./routes/webhooks.route.js";
import { authRouter } from "./routes/auth.route.js";
import { documentsRouter } from "./routes/documents.route.js";
import { documentFileRouter } from "./routes/documentFile.route.js";
import { chatRouter } from "./routes/chat.route.js";
import { conversationsRouter } from "./routes/conversations.route.js";
import { publicRouter } from "./routes/public.route.js";
import { usageRouter } from "./routes/usage.route.js";
import { analyticsRouter } from "./routes/analytics.route.js";

const CORRELATION_ID_PATTERN = /^[\w.-]{1,64}$/;

/** Builds the Express app without listening, so tests can use it directly. */
export function createApp() {
  const app = express();

  // Decides whether req.ip comes from X-Forwarded-For. 0 trusts no proxy.
  app.set("trust proxy", env.TRUST_PROXY_HOPS);

  app.use((req, res, next) => {
    const received = req.headers["x-correlation-id"];
    const id =
      typeof received === "string" && CORRELATION_ID_PATTERN.test(received)
        ? received
        : randomUUID();
    req.headers["x-correlation-id"] = id;
    res.setHeader("X-Correlation-ID", id);
    next();
  });

  app.use(httpLogger);
  app.use(helmet());
  app.use(cors({ origin: allowedOrigins, credentials: true }));

  // Before express.json: signature checks need the raw body
  app.use("/api/webhooks", webhookRouter);
  app.use(express.json({ limit: "1mb" }));

  app.get("/api/health", async (_req: Request, res: Response) => {
    try {
      await db.$queryRaw`SELECT 1`;
      if (redis.status !== "ready") {
        await redis.connect();
      }
      await redis.ping();
      res.status(200).json({
        status: "ok",
        version: "1.0.0",
        timestamp: new Date().toISOString(),
        db: "ok",
        redis: "ok",
      });
    } catch (error) {
      logger.error({ err: error }, "Health Check Failed");
      res.status(503).json({
        status: "error",
        error: "Service unavailable",
        timestamp: new Date().toISOString(),
        db: "error",
        redis: "error",
      });
    }
  });

  app.use(clerkMiddleware());

  app.use("/api/public", publicRouter);
  app.use("/api/auth", authRouter);
  app.use("/api/documents", documentsRouter);
  app.use("/api/documents", documentFileRouter);
  app.use("/api/chat", chatRouter); // rate limited inside, once the tenant is known
  app.use("/api/conversations", conversationsRouter);
  app.use("/api/usage", usageRouter);
  app.use("/api/analytics", analyticsRouter);

  app.use((_req: Request, res: Response) => {
    res.status(404).json({ error: "Not found", code: "NOT_FOUND" });
  });
  app.use(errorHandler);

  return app;
}
