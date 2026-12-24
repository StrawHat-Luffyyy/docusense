import { AxiosError, type InternalAxiosRequestConfig } from "axios";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { apiClient, apiFetch, setClerkTokenGetter } from "@/lib/api/client";

const assign = vi.fn();
const getToken = vi.fn();
const sentTokens: unknown[] = [];

/** Answers 401 unless the request carries the token "fresh". */
function respond(config: InternalAxiosRequestConfig) {
  const token = config.headers.Authorization;
  sentTokens.push(token);
  const response = {
    config,
    data: { ok: true },
    headers: {},
    status: token === "Bearer fresh" ? 200 : 401,
    statusText: "",
  };
  if (response.status === 200) return Promise.resolve(response);
  return Promise.reject(
    new AxiosError("401", "ERR", config, undefined, response),
  );
}

beforeEach(() => {
  sentTokens.length = 0;
  assign.mockReset();
  getToken.mockReset();
  setClerkTokenGetter(getToken);
  apiClient.defaults.adapter = respond;
  vi.stubGlobal("location", { pathname: "/dashboard", assign });
});
afterEach(() => vi.unstubAllGlobals());

test("a 401 is retried once with a new token", async () => {
  getToken.mockImplementation(async ({ skipCache }) =>
    skipCache ? "fresh" : "stale",
  );
  const response = await apiClient.post("/x", { a: 1 });
  expect(response.data).toEqual({ ok: true });
  expect(sentTokens).toEqual(["Bearer stale", "Bearer fresh"]);
  expect(assign).not.toHaveBeenCalled();
});

test("a 401 with a live session is an error, not a redirect loop", async () => {
  getToken.mockResolvedValue("stale");
  await expect(apiClient.get("/x")).rejects.toThrow("401");
  expect(sentTokens).toHaveLength(2);
  expect(assign).not.toHaveBeenCalled();
});

test("a 401 without a session goes to sign-in", async () => {
  getToken.mockResolvedValue(null);
  await expect(apiClient.get("/x")).rejects.toThrow("401");
  expect(assign).toHaveBeenCalledExactlyOnceWith("/sign-in");
});

test("a 401 on the sign-in page stays there", async () => {
  vi.stubGlobal("location", { pathname: "/sign-in", assign });
  getToken.mockResolvedValue(null);
  await expect(apiClient.get("/x")).rejects.toThrow("401");
  expect(assign).not.toHaveBeenCalled();
});

test("apiFetch sends the token and retries a 401 the same way", async () => {
  getToken.mockImplementation(async ({ skipCache }) =>
    skipCache ? "fresh" : "stale",
  );
  const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
    const token = (init.headers as Headers).get("Authorization");
    return new Response(null, { status: token === "Bearer fresh" ? 200 : 401 });
  });
  vi.stubGlobal("fetch", fetchMock);
  const response = await apiFetch("/api/chat", { method: "POST" });
  expect(response.status).toBe(200);
  expect(fetchMock).toHaveBeenCalledTimes(2);
});
