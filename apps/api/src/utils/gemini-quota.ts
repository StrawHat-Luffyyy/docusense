import { ApiError } from "@google/genai";

/** Overloaded, or our quota for this model is used up. Another may still work. */
export const isOverloaded = (error: unknown) =>
  error instanceof ApiError && [429, 503, 529].includes(error.status);

const DEFAULT_WAIT_MS = 30_000;
const MAX_WAIT_MS = 90_000;

export interface QuotaRefusal {
  /** Used up until tomorrow, so waiting for it makes no sense */
  isDaily: boolean;
  waitMs: number;
}

/**
 * Reads a "too many requests" answer from Gemini, or returns null for any
 * other error. The SDK keeps only the text of the answer, which is JSON:
 * `QuotaFailure` names the limits that were hit, for example
 * "EmbedContentRequestsPerMinutePerUserPerProjectPerModel-FreeTier", and
 * `RetryInfo` says when to come back, for example "21s".
 */
export function readQuotaRefusal(error: unknown): QuotaRefusal | null {
  if (!(error instanceof ApiError) || error.status !== 429) return null;

  const quotaIds = [...error.message.matchAll(/"quotaId":\s*"([^"]+)"/g)];
  const seconds = Number(
    /"retryDelay":\s*"([\d.]+)s"/.exec(error.message)?.[1],
  );
  return {
    isDaily: quotaIds.some(([, id]) => id.includes("PerDay")),
    // One second more, because Google rounds
    waitMs: seconds
      ? Math.min(seconds * 1000 + 1000, MAX_WAIT_MS)
      : DEFAULT_WAIT_MS,
  };
}
