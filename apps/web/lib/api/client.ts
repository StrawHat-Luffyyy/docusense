import axios, { type InternalAxiosRequestConfig } from "axios";
import { ApiError, NETWORK_ERROR_MESSAGE } from "@/lib/api/errors";

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    "Content-Type": "application/json",
  },
});

const WAKE_TIMEOUT_MS = 300_000;
const WAKE_PAUSE_MS = 15_000;

/**
 * Waits until the API is up, for up to five minutes. The free host puts it to
 * sleep when idle. When measured, it often refused requests for about a minute,
 * then held one open for one to two minutes while the API started. So send a
 * request without headers, which needs no preflight, and pause if it is refused.
 */
export async function wakeApi(): Promise<boolean> {
  const signal = AbortSignal.timeout(WAKE_TIMEOUT_MS);
  while (!signal.aborted) {
    try {
      await fetch(`${API_BASE_URL}/api/health`, { signal });
      return true; // any answer that can be read comes from the API
    } catch {
      await new Promise((resolve) => setTimeout(resolve, WAKE_PAUSE_MS));
    }
  }
  return false;
}

type TokenGetter = (options?: {
  skipCache?: boolean;
}) => Promise<string | null>;

// Clerk only hands out tokens through a hook, so providers.tsx passes it in
let clerkTokenGetter: TokenGetter | null = null;

export function setClerkTokenGetter(getter: TokenGetter) {
  clerkTokenGetter = getter;
}

async function getToken(skipCache = false): Promise<string | null> {
  try {
    return (await clerkTokenGetter?.({ skipCache })) ?? null;
  } catch (error) {
    console.error("Failed to get Clerk token:", error);
    return null;
  }
}

/**
 * After a 401: a fresh token to retry with, or null when the session is over.
 * Only a missing session leads to /sign-in. If Clerk still has a session, the
 * sign-in page would send the user straight back here and start a loop.
 */
async function renewToken(): Promise<string | null> {
  const token = await getToken(true);
  if (!token && !window.location.pathname.startsWith("/sign-in")) {
    window.location.assign("/sign-in");
  }
  return token;
}

apiClient.interceptors.request.use(async (config) => {
  if (config.headers.Authorization) return config; // a retry with a new token
  const token = await getToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const config = error.config as
      (InternalAxiosRequestConfig & { isRetry?: boolean }) | undefined;
    if (error.response?.status === 401 && config && !config.isRetry) {
      const token = await renewToken();
      if (token) {
        config.isRetry = true;
        config.headers.Authorization = `Bearer ${token}`;
        return apiClient(config);
      }
    }
    return Promise.reject(error);
  },
);

/** fetch with the same base URL, token and 401 handling, for streamed responses. */
export async function apiFetch(
  path: string,
  init: RequestInit,
): Promise<Response> {
  const request = async (token: string | null) => {
    const headers = new Headers(init.headers);
    if (token) headers.set("Authorization", `Bearer ${token}`);
    try {
      return await fetch(`${API_BASE_URL}${path}`, { ...init, headers });
    } catch (error) {
      if (init.signal?.aborted) throw error;
      throw new ApiError(NETWORK_ERROR_MESSAGE);
    }
  };

  const response = await request(await getToken());
  if (response.status !== 401) return response;
  const token = await renewToken();
  return token ? request(token) : response;
}
