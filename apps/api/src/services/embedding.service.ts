import { aiConfig, genAI } from "../config/ai.js";
import { logger } from "../utils/logger.js";

/** Gemini accepts at most 100 texts per batch request */
const EMBEDDING_BATCH_SIZE = 100;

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

export const embeddingService = {
  /** Returns one normalized vector per text, in the same order. */
  async createEmbeddings(
    texts: string[],
    taskType: EmbeddingTask,
  ): Promise<number[][]> {
    const { embeddingModel, embeddingDimensions } = aiConfig;
    logger.debug(`Calling Gemini to embed ${texts.length} texts...`);

    const vectors: number[][] = [];
    for (let i = 0; i < texts.length; i += EMBEDDING_BATCH_SIZE) {
      const batch = texts.slice(i, i + EMBEDDING_BATCH_SIZE);
      const response = await genAI.models.embedContent({
        model: embeddingModel,
        contents: batch,
        config: {
          taskType,
          outputDimensionality: embeddingDimensions,
          httpOptions: {
            timeout: 60_000,
            // The SDK backs off and retries on 429, 503 and other transient errors
            retryOptions: { attempts: 5, initialDelay: 1, maxDelay: 20 },
          },
        },
      });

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
