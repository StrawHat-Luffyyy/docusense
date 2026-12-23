import express, { Request, Response } from "express";
import { ApiError } from "@google/genai";
import { z } from "zod";
import {
  requireAuth,
  injectTenantContext,
} from "../middleware/auth.middleware.js";
import { rateLimiters } from "../middleware/rateLimit.middleware.js";
import { validateBody } from "../middleware/validate.js";
import { chatService, RETRIEVAL_TOP_K } from "../services/chat.service.js";
import { usageService } from "../services/usage.service.js";
import { aiConfig } from "../config/ai.js";
import { logger } from "../utils/logger.js";

export const chatRouter = express.Router();

const NOTHING_FOUND =
  "I could not find anything about that in your documents. Try rephrasing the question, or check that the right documents are uploaded and indexed.";

const chatBodySchema = z.object({
  message: z.string().trim().min(1).max(4000),
  conversationId: z.uuid().optional(),
  documentIds: z.array(z.uuid()).max(20).optional(),
});

/** The model finished without an answer, for example because it was blocked */
class NoAnswerError extends Error {}

function describeError(error: unknown) {
  if (error instanceof NoAnswerError) {
    return {
      status: 502,
      code: "NO_ANSWER",
      error: "The AI did not return an answer. Try rephrasing your question.",
    };
  }
  if (error instanceof ApiError && [429, 503].includes(error.status)) {
    return {
      status: 503,
      code: "AI_OVERLOADED",
      error: "The AI service is overloaded. Please try again in a moment.",
    };
  }
  return {
    status: 500,
    code: "CHAT_FAILED",
    error: "Something went wrong while answering. Please try again.",
  };
}

chatRouter.post(
  "/",
  requireAuth,
  injectTenantContext,
  rateLimiters.chat,
  validateBody(chatBodySchema),
  async (req: Request, res: Response): Promise<void> => {
    const { message, documentIds } = req.body as z.infer<typeof chatBodySchema>;
    const tenantId = req.tenantId!;

    // Stop working on the answer when the reader is gone
    const disconnected = new AbortController();
    res.on("close", () => {
      if (!res.writableFinished) disconnected.abort();
    });

    let isAllowed: boolean;
    try {
      isAllowed = await usageService.checkAndIncrementQuery(tenantId);
    } catch (error) {
      logger.error({ err: error, tenantId }, "Failed to check usage limits");
      res.status(503).json({
        error: "We could not check your usage right now. Please try again.",
        code: "USAGE_UNAVAILABLE",
      });
      return;
    }
    if (!isAllowed) {
      res.status(429).json({
        error: `Your workspace has used all ${usageService.QUERY_LIMIT} questions for this month.`,
        code: "QUERY_LIMIT",
      });
      return;
    }

    const send = (event: object) => {
      if (!res.headersSent) {
        res.setHeader("Content-Type", "text/event-stream");
        res.setHeader("Cache-Control", "no-cache, no-transform");
        res.setHeader("Connection", "keep-alive");
        res.setHeader("X-Accel-Buffering", "no");
      }
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    };

    let answered = false;
    try {
      const retrievalStart = Date.now();
      const chunks = await chatService.retrieveContext(
        tenantId,
        message,
        RETRIEVAL_TOP_K,
        documentIds,
      );
      const retrievalTimeMs = Date.now() - retrievalStart;
      if (disconnected.signal.aborted) return;

      const generationStart = Date.now();
      if (chunks.length === 0) {
        send({ text: NOTHING_FOUND });
      } else {
        const stream = await chatService.streamAnswer(
          chunks,
          message,
          disconnected.signal,
        );
        for await (const { text } of stream) {
          if (disconnected.signal.aborted) return;
          if (!text) continue;
          answered = true;
          send({ text });
        }
        if (!answered) throw new NoAnswerError();
      }
      const generationTimeMs = Date.now() - generationStart;

      const citations = chatService.formatCitations(chunks);
      send({ citations });

      // Shown in the Retrieval Inspector
      const avgConfidence =
        chunks.reduce((sum, chunk) => sum + chunk.score, 0) /
        Math.max(chunks.length, 1);
      send({
        metadata: {
          retrievalTimeMs,
          generationTimeMs,
          chunksRetrieved: chunks.length,
          avgConfidence: Math.round(avgConfidence * 1000) / 1000,
          citationCount: citations.length,
          embeddingModel: aiConfig.embeddingModel,
          llmModel: aiConfig.chatModel,
        },
      });

      res.write("data: [DONE]\n\n");
      res.end();
    } catch (error) {
      if (disconnected.signal.aborted) return;
      logger.error({ err: error, tenantId }, "Chat failed");

      if (!answered) {
        await usageService.refundQuery(tenantId).catch((err: unknown) => {
          logger.error({ err, tenantId }, "Failed to refund a query");
        });
      }

      const { status, ...body } = describeError(error);
      if (res.headersSent) {
        send(body);
        res.end();
      } else {
        res.status(status).json(body);
      }
    }
  },
);
