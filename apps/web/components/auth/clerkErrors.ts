import {
  isClerkAPIResponseError,
  isClerkRuntimeError,
} from "@clerk/nextjs/errors";

interface ApiError {
  code: string;
  message?: string;
  longMessage?: string;
}

const MESSAGES: Record<string, string> = {
  form_code_incorrect: "That code is not right. Check it and try again.",
  verification_expired: "That code has expired. Request a new one.",
  verification_failed: "Too many wrong codes. Request a new one.",
  oauth_access_denied:
    "Sign-in was cancelled. Try again, or use your email instead.",
  captcha_invalid:
    "The bot check did not pass. Refresh the page and try again.",
  captcha_missing_token:
    "The bot check did not load. Turn off any content blockers for this page, refresh and try again.",
  user_locked:
    "This account is locked after too many attempts. Try again later.",
};

const RATE_LIMIT_CODES = ["too_many_requests", "signup_rate_limit_exceeded"];

function firstApiError(err: unknown): ApiError | undefined {
  return isClerkAPIResponseError(err) ? err.errors[0] : undefined;
}

export function hasErrorCode(err: unknown, ...codes: string[]): boolean {
  const code = firstApiError(err)?.code;
  return code !== undefined && codes.includes(code);
}

/** Text for one Clerk error, such as the one left on a failed OAuth attempt. */
export function apiErrorMessage(error: ApiError, fallback: string): string {
  return MESSAGES[error.code] ?? (error.longMessage || error.message || fallback);
}

/**
 * Problems that have nothing to do with whether an account exists: rate limits,
 * the network, the bot check, a malformed email, or an outage.
 * Returns null for everything else.
 */
export function accountNeutralMessage(err: unknown): string | null {
  if (isClerkAPIResponseError(err)) {
    const error = err.errors[0];
    if (err.status === 429 || RATE_LIMIT_CODES.includes(error?.code ?? "")) {
      return err.retryAfter
        ? `Too many attempts. Try again in ${err.retryAfter} seconds.`
        : "Too many attempts. Wait a minute and try again.";
    }
    if (err.status >= 500) {
      return "The sign-in service is having problems. Try again in a moment.";
    }
    if (error?.code.startsWith("captcha_")) {
      return apiErrorMessage(error, "The bot check did not pass.");
    }
    if (error?.code === "form_param_format_invalid") {
      return "Enter a valid email address.";
    }
    return null;
  }
  if (isClerkRuntimeError(err) || err instanceof TypeError) {
    return "We could not reach the sign-in service. Check your connection and try again.";
  }
  return null;
}

export function authErrorMessage(err: unknown, fallback: string): string {
  const error = firstApiError(err);
  // The format error can be about any field here, so keep Clerk's own wording
  if (error?.code !== "form_param_format_invalid") {
    const neutral = accountNeutralMessage(err);
    if (neutral) return neutral;
  }
  return error ? apiErrorMessage(error, fallback) : fallback;
}
