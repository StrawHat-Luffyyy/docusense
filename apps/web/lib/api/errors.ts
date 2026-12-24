import axios from "axios";

/** An error whose message is written for the user. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export const NETWORK_ERROR_MESSAGE =
  "Can't reach the server. Check your connection and try again.";

/**
 * Reads the message and code from an error body: `{ error: string, code? }`,
 * or the older `{ error: { message } }`. Anything else gives an empty object.
 */
export function parseErrorBody(body: unknown): {
  message?: string;
  code?: string;
} {
  if (typeof body !== "object" || body === null) return {};
  const { error, code } = body as { error?: unknown; code?: unknown };
  const message =
    typeof error === "object" && error !== null
      ? (error as { message?: unknown }).message
      : error;
  return {
    message: typeof message === "string" && message ? message : undefined,
    code: typeof code === "string" ? code : undefined,
  };
}

/** Text to show the user for any thrown value. Never leaks internal errors. */
export function getErrorMessage(
  error: unknown,
  fallback = "Something went wrong. Please try again.",
): string {
  if (error instanceof ApiError) return error.message;
  if (axios.isAxiosError(error)) {
    if (!error.response) return NETWORK_ERROR_MESSAGE;
    return parseErrorBody(error.response.data).message ?? fallback;
  }
  return fallback;
}
