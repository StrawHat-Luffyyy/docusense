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
  "Can't reach the server. It may be waking up, so try again in a few minutes. If that doesn't help, check your connection.";

/** The request got no answer from the API that the browser could read. */
export function isUnreachable(error: unknown): boolean {
  return axios.isAxiosError(error) && !error.response;
}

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
  if (isUnreachable(error)) return NETWORK_ERROR_MESSAGE;
  if (axios.isAxiosError(error) && error.response) {
    return parseErrorBody(error.response.data).message ?? fallback;
  }
  return fallback;
}
