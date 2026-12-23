import { Request, Response, NextFunction } from "express";
import { randomUUID } from "crypto";
import { getAuth } from "@clerk/express";
import { redis } from "../config/redis.js";
import { logger } from "../utils/logger.js";

export interface RateLimitOptions {
  /** Time window in seconds */
  windowSec: number;
  /** Maximum requests allowed per window */
  maxRequests: number;
  /** Key prefix for Redis */
  prefix?: string;
  /** If true, strictly reject requests (503) when Redis fails instead of using in-memory fallback */
  failClosed?: boolean;
  /** Count per signed-in user, across all of their workspaces */
  perUser?: boolean;
}

// In-memory fallback sliding window store for Redis outages
const memoryFallbackStore = new Map<string, number[]>();

export function resetMemoryFallbackStore() {
  memoryFallbackStore.clear();
}

// Prune stale in-memory entries periodically (unref'd to prevent keeping Node process alive)
const pruneTimer = setInterval(() => {
  const now = Date.now();
  for (const [key, timestamps] of memoryFallbackStore.entries()) {
    const valid = timestamps.filter((t) => now - t < 300_000);
    if (valid.length === 0) {
      memoryFallbackStore.delete(key);
    } else {
      memoryFallbackStore.set(key, valid);
    }
  }
}, 300_000);
pruneTimer.unref();

/**
 * Checks and records a request in one atomic step, so parallel requests cannot
 * all see a free slot. A rejected request is not recorded: a client that keeps
 * retrying does not extend its own block.
 *
 * KEYS[1] key. ARGV: now (ms), window (ms), max requests, unique member.
 * Returns { allowed (0 or 1), requests in the window, ms until a slot frees }.
 */
export const SLIDING_WINDOW_SCRIPT = `
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
redis.call("ZREMRANGEBYSCORE", KEYS[1], 0, now - window)
local count = redis.call("ZCARD", KEYS[1])
if count >= tonumber(ARGV[3]) then
  local oldest = redis.call("ZRANGE", KEYS[1], 0, 0, "WITHSCORES")
  return { 0, count, tonumber(oldest[2]) + window - now }
end
redis.call("ZADD", KEYS[1], now, ARGV[4])
redis.call("PEXPIRE", KEYS[1], window)
return { 1, count + 1, 0 }
`;

async function hitRedis(
  key: string,
  now: number,
  windowMs: number,
  maxRequests: number,
): Promise<[number, number, number]> {
  // Commands on a broken connection queue up and never answer
  if (redis.status !== "ready") {
    throw new Error(`Redis is not ready (${redis.status})`);
  }
  return (await redis.eval(
    SLIDING_WINDOW_SCRIPT,
    1,
    key,
    now,
    windowMs,
    maxRequests,
    `${now}:${randomUUID()}`,
  )) as [number, number, number];
}

/** Same rules as the script, for this process only. Used when Redis is down. */
function hitMemory(
  key: string,
  now: number,
  windowMs: number,
  maxRequests: number,
): [number, number, number] {
  const history = (memoryFallbackStore.get(key) || []).filter(
    (t) => t > now - windowMs,
  );
  if (history.length >= maxRequests) {
    return [0, history.length, history[0] + windowMs - now];
  }
  history.push(now);
  memoryFallbackStore.set(key, history);
  return [1, history.length, 0];
}

/**
 * Sliding window rate limiter backed by Redis.
 *
 * Mount it after injectTenantContext to limit per tenant. Without a tenant it
 * limits per IP address, which depends on TRUST_PROXY_HOPS being right. With
 * `perUser` it needs requireAuth before it.
 *
 * If Redis is down, an in-memory window per process takes over, or requests
 * are refused when `failClosed` is set.
 */
export function rateLimit(options: RateLimitOptions) {
  const {
    windowSec,
    maxRequests,
    prefix = "rl",
    failClosed = false,
    perUser = false,
  } = options;
  const windowMs = windowSec * 1000;

  return async (req: Request, res: Response, next: NextFunction) => {
    const identifier =
      (perUser ? getAuth(req).userId : req.tenantId) || req.ip || "anonymous";
    const key = `${prefix}:${identifier}`;
    const now = Date.now();

    let result: [number, number, number];
    try {
      result = await hitRedis(key, now, windowMs, maxRequests);
    } catch (error) {
      logger.error(
        { err: error, key, failClosed },
        "Rate limit Redis error, activating fallback protection",
      );
      if (failClosed) {
        res.status(503).json({
          error: "Service temporarily unavailable. Please try again shortly.",
          code: "RATE_LIMITER_OFFLINE",
        });
        return;
      }
      result = hitMemory(key, now, windowMs, maxRequests);
    }

    const [allowed, count, retryAfterMs] = result;
    res.setHeader("X-RateLimit-Limit", maxRequests);
    res.setHeader("X-RateLimit-Remaining", Math.max(0, maxRequests - count));

    if (!allowed) {
      const retryAfter = Math.max(1, Math.ceil(retryAfterMs / 1000));
      res.setHeader("Retry-After", retryAfter);
      logger.warn({ key, count, maxRequests }, "Rate limit exceeded");
      res.status(429).json({
        error: "Too many requests. Please slow down.",
        code: "RATE_LIMITED",
        retryAfter,
      });
      return;
    }
    next();
  };
}

/** Requests per minute, per tenant unless noted. */
export const rateLimiters = {
  /**
   * Everything one signed-in user does. The limits below start anew in every
   * workspace, and anybody can create workspaces.
   */
  user: rateLimit({
    windowSec: 60,
    maxRequests: 300,
    prefix: "rl:user",
    perUser: true,
  }),
  /** Each sync asks Clerk, whose own limit is shared by all users */
  sync: rateLimit({
    windowSec: 60,
    maxRequests: 20,
    prefix: "rl:sync",
    perUser: true,
  }),
  chat: rateLimit({ windowSec: 60, maxRequests: 30, prefix: "rl:chat" }),
  /** The web app uploads up to 10 files at once: room for three such batches */
  upload: rateLimit({ windowSec: 60, maxRequests: 30, prefix: "rl:upload" }),
  process: rateLimit({ windowSec: 60, maxRequests: 40, prefix: "rl:process" }),
  /** Sharing and deleting documents */
  mutation: rateLimit({
    windowSec: 60,
    maxRequests: 30,
    prefix: "rl:mutation",
  }),
  /** Public share links, per IP address */
  public: rateLimit({ windowSec: 60, maxRequests: 60, prefix: "rl:public" }),
};
