import type { EmbedContentResponse } from "@google/genai";
import { aiConfig, genAI } from "../config/ai.js";
import { readQuotaRefusal } from "../utils/gemini-quota.js";
import { logger } from "../utils/logger.js";

/**
 * Gemini accepts 100 texts per request, and its free tier 100 per minute. It
 * refuses a request that does not fit as a whole, without counting it. So this
 * leaves 10 per minute for questions while a long document is processed.
 */
const EMBEDDING_BATCH_SIZE = 90;

/** How often the same batch may be refused before the document fails */
const MAX_REFUSALS = 10;

const TRANSIENT_STATUS_CODES = [408, 500, 502, 503, 504, 529];

/** Documents and questions are embedded differently so that they match better */
export type EmbeddingTask = "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY";

/**
 * Scales a vector to length 1. Google only normalizes the full 3072-value
 * output of gemini-embedding-001, shorter ones have to be normalized here.
 */
function normalize(values: number[]): number[] {
  const length = Math.hypot(...values);
  if (!Number.isFinite(length) || length === 0) {
    throw new Error("Embedding model returned an unusable vector");
  }
  return values.map((value) => value / length);
}

async function embedBatch(
  batch: string[],
  taskType: EmbeddingTask,
): Promise<EmbedContentResponse> {
  const isDocument = taskType === "RETRIEVAL_DOCUMENT";
  for (let refusals = 1; ; refusals++) {
    try {
      return await genAI.models.embedContent({
        model: aiConfig.embeddingModel,
        contents: batch,
        config: {
          taskType,
          outputDimensionality: aiConfig.embeddingDimensions,
          httpOptions: {
            timeout: 60_000,
            // The SDK backs off and retries on 503 and other transient errors.
            // It also does on 429, but only for seconds. That is right for a
            // person who waits for an answer, and too short for a document.
            retryOptions: {
              attempts: 5,
              initialDelay: 1,
              maxDelay: 20,
              ...(isDocument && { httpStatusCodes: TRANSIENT_STATUS_CODES }),
            },
          },
        },
      });
    } catch (error) {
      const refusal = isDocument ? readQuotaRefusal(error) : null;
      if (!refusal || refusal.isDaily || refusals >= MAX_REFUSALS) throw error;
      logger.info({ waitMs: refusal.waitMs }, "Waiting for the Gemini limit");
      await new Promise((resolve) => setTimeout(resolve, refusal.waitMs));
    }
  }
}

export const embeddingService = {
  /**
   * Returns one normalized vector per text, in the same order. Documents wait
   * whenever the limit per minute is used up, so a long one can take many
   * minutes. `beforeBatch` can throw to stop the work in between.
   */
  async createEmbeddings(
    texts: string[],
    taskType: EmbeddingTask,
    beforeBatch?: () => Promise<void>,
  ): Promise<number[][]> {
    const { embeddingModel, embeddingDimensions } = aiConfig;
    logger.debug(`Calling Gemini to embed ${texts.length} texts...`);

    const vectors: number[][] = [];
    for (let i = 0; i < texts.length; i += EMBEDDING_BATCH_SIZE) {
      const batch = texts.slice(i, i + EMBEDDING_BATCH_SIZE);
      await beforeBatch?.();
      const response = await embedBatch(batch, taskType);

      const embeddings = response.embeddings ?? [];
      if (embeddings.length !== batch.length) {
        throw new Error(
          `Embedding model ${embeddingModel} returned ${embeddings.length} vectors for ${batch.length} texts`,
        );
      }

      for (const { values = [] } of embeddings) {
        if (values.length !== embeddingDimensions) {
          throw new Error(
            `Embedding model ${embeddingModel} returned ${values.length} dimensions but EMBEDDING_DIMENSIONS is ${embeddingDimensions}. It must match both the model and the Pinecone index.`,
          );
        }
        vectors.push(normalize(values));
      }
    }
    return vectors;
  },
};
