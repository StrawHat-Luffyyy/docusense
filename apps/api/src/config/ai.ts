import { GoogleGenAI } from "@google/genai";
import { env } from "./env.js";

/**
 * Single source of truth for model names and vector size.
 * EMBEDDING_DIMENSIONS must match the Pinecone index. Changing it, or the
 * embedding model, means every document has to be re-indexed.
 */
export const aiConfig = {
  chatModel: env.GEMINI_CHAT_MODEL,
  embeddingModel: env.GEMINI_EMBEDDING_MODEL,
  embeddingDimensions: env.EMBEDDING_DIMENSIONS,
} as const;

export const genAI = new GoogleGenAI({
  apiKey: env.GEMINI_API_KEY,
  // The SDK defaults to v1, but Google documents embeddings for v1beta only
  apiVersion: "v1beta",
});
