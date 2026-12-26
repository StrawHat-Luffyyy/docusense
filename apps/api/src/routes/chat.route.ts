import express, { Request, Response } from "express";
import { randomUUID } from "crypto";
import { getAuth } from "@clerk/express";
import { z } from "zod";
import {
  requireAuth,
  injectTenantContext,
} from "../middleware/auth.middleware.js";
import { rateLimiters } from "../middleware/rateLimit.middleware.js";
import { validateBody, withoutNul } from "../middleware/validate.js";
import {
  chatService,
  HISTORY_MESSAGES,
  RETRIEVAL_TOP_K,
} from "../services/chat.service.js";
import { conversationService } from "../services/conversation.service.js";
import { usageService } from "../services/usage.service.js";
import { aiConfig } from "../config/ai.js";
import type { RetrievedChunk } from "../types/citation.js";
import { isOverloaded } from "../utils/gemini-quota.js";
import { logger } from "../utils/logger.js";

export const chatRouter = express.Router();

const NOTHING_FOUND =
  "I could not find anything about that in your documents. Try rephrasing the question, or check that the right documents are uploaded and indexed.";
const NOTHING_FOUND_IN_SCOPE =
  "I could not find anything about that in the documents this chat is limited to. Try rephrasing the question, or choose other documents.";

const chatBodySchema = z.object({
  message: z.string().overwrite(withoutNul).trim().min(1).max(4000),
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
  if (isOverloaded(error)) {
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
    const body = req.body as z.infer<typeof chatBodySchema>;
    const { message } = body;
    const tenantId = req.tenantId!;
    const owner = { organizationId: tenantId, userId: getAuth(req).userId! };

    // Stop working on the answer when the reader is gone
    const disconnected = new AbortController();
    res.on("close", () => {
      if (!res.writableFinished) disconnected.abort();
    });

    // Both throw or answer before the question counts towards the limit
    const saved = body.conversationId
      ? await conversationService.find(owner, body.conversationId)
      : null;
    const conversationId = saved?.id ?? randomUUID();
    const history = saved
      ? await conversationService.recentMessages(
          owner,
          conversationId,
          HISTORY_MESSAGES,
        )
      : [];

    // An empty list means the whole workspace. Left out, the chat keeps its own
    const scope = [...new Set(body.documentIds ?? saved?.documentIds ?? [])];
    const searchable =
      scope.length > 0 ? await chatService.findSearchable(tenantId, scope) : [];
    if (scope.length > 0 && searchable.length === 0) {
      // Same answer for deleted, unfinished, unknown and other tenants' ids.
      // Never search the whole workspace instead.
      res.status(409).json({
        error:
          "None of the documents this chat is limited to can be searched. They may have been deleted. Choose other documents or all documents, then ask again.",
        code: "SCOPE_UNAVAILABLE",
      });
      return;
    }

    let reached: Awaited<ReturnType<typeof usageService.useQuestion>>;
    try {
      reached = await usageService.useQuestion(tenantId, owner.userId);
    } catch (error) {
      logger.error({ err: error, tenantId }, "Failed to check usage limits");
      res.status(503).json({
        error: "We could not check your usage right now. Please try again.",
        code: "USAGE_UNAVAILABLE",
      });
      return;
    }
    if (reached === "USER") {
      res.status(429).json({
        error: `You have used all ${usageService.USER_QUERY_LIMIT} of your questions for this month. They count across all your workspaces.`,
        code: "USER_QUERY_LIMIT",
      });
      return;
    }
    if (reached === "WORKSPACE") {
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

    let answer = "";
    let answerModel: string = aiConfig.chatModel;
    let chunks: RetrievedChunk[] = [];
    let failure: unknown;
    const sendText = (text: string) => {
      if (!res.headersSent) send({ conversationId });
      answer += text;
      send({ text });
    };

    try {
      const retrievalStart = Date.now();
      const query = await chatService.rewriteQuestion(
        history,
        message,
        disconnected.signal,
      );
      disconnected.signal.throwIfAborted();
      chunks = await chatService.retrieveContext(
        tenantId,
        query,
        RETRIEVAL_TOP_K,
        searchable,
      );
      const retrievalTimeMs = Date.now() - retrievalStart;
      disconnected.signal.throwIfAborted();

      const generationStart = Date.now();
      if (chunks.length === 0) {
        sendText(scope.length > 0 ? NOTHING_FOUND_IN_SCOPE : NOTHING_FOUND);
      } else {
        const stream = chatService.streamAnswer(
          chunks,
          message,
          disconnected.signal,
          history,
        );
        for await (const { model, text } of stream) {
          disconnected.signal.throwIfAborted();
          // The backup starts over. Until then the reader keeps what there is
          if (answer && model !== answerModel) {
            answer = "";
            send({ restart: true });
          }
          answerModel = model;
          sendText(text);
        }
        if (!answer) throw new NoAnswerError();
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
          llmModel: answerModel,
        },
      });
    } catch (error) {
      failure = error;
    }

    // Keep what the reader saw, also when the answer broke off. Before [DONE],
    // so that a follow-up finds it.
    if (answer) {
      try {
        await conversationService.saveExchange(owner, {
          conversationId,
          isNew: !saved,
          documentIds: scope,
          question: message,
          answer,
          citations: chatService.formatCitations(chunks),
        });
      } catch (err) {
        logger.error({ err, tenantId, conversationId }, "Failed to save chat");
      }
    }

    if (disconnected.signal.aborted) return;
    if (!failure) {
      res.write("data: [DONE]\n\n");
      res.end();
      return;
    }

    logger.error({ err: failure, tenantId }, "Chat failed");
    if (!answer) {
      await usageService
        .refundQuestion(tenantId, owner.userId)
        .catch((err: unknown) => {
          logger.error({ err, tenantId }, "Failed to refund a question");
        });
    }

    const { status, ...errorBody } = describeError(failure);
    if (res.headersSent) {
      send(errorBody);
      res.end();
    } else {
      res.status(status).json(errorBody);
    }
  },
);
