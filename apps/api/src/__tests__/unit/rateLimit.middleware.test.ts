import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { Redis } from "ioredis";
import { randomUUID } from "crypto";

const redis = vi.hoisted(() => ({ status: "ready", eval: vi.fn() }));
vi.mock("../../config/redis.js", () => ({ redis }));

const { rateLimit, resetMemoryFallbackStore, SLIDING_WINDOW_SCRIPT } =
  await import("../../middleware/rateLimit.middleware.js");

type Limiter = ReturnType<typeof rateLimit>;

async function hit(limiter: Limiter, req: object = { tenantId: "t1" }) {
  const headers: Record<string, unknown> = {};
  const res: any = {
    setHeader: (name: string, value: unknown) => (headers[name] = value),
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
  };
  const next = vi.fn();
  await limiter(req as any, res, next);
  return {
    passed: next.mock.calls.length === 1,
    status: res.status.mock.calls[0]?.[0],
    body: res.json.mock.calls[0]?.[0],
    headers,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  redis.status = "ready";
  resetMemoryFallbackStore();
});
afterEach(() => vi.useRealTimers());

describe("with Redis", () => {
  it("lets a request through and reports what is left", async () => {
    redis.eval.mockResolvedValue([1, 3, 0]);
    const result = await hit(rateLimit({ windowSec: 60, maxRequests: 5 }));
    expect(result.passed).toBe(true);
    expect(result.headers).toMatchObject({
      "X-RateLimit-Limit": 5,
      "X-RateLimit-Remaining": 2,
    });
  });

  it("answers 429 with the time until a slot frees", async () => {
    redis.eval.mockResolvedValue([0, 5, 12_300]);
    const result = await hit(rateLimit({ windowSec: 60, maxRequests: 5 }));
    expect(result.passed).toBe(false);
    expect(result.status).toBe(429);
    expect(result.headers["Retry-After"]).toBe(13);
    expect(result.body).toEqual({
      error: "Too many requests. Please slow down.",
      code: "RATE_LIMITED",
      retryAfter: 13,
    });
  });

  it("checks and adds in a single script call, keyed by tenant before IP", async () => {
    redis.eval.mockResolvedValue([1, 1, 0]);
    const limiter = rateLimit({ windowSec: 60, maxRequests: 5, prefix: "p" });
    await hit(limiter, { tenantId: "t1", ip: "1.1.1.1" });
    await hit(limiter, { ip: "1.1.1.1" });
    expect(redis.eval.mock.calls.map((call) => call[2])).toEqual([
      "p:t1",
      "p:1.1.1.1",
    ]);
  });
});

describe("without Redis", () => {
  it.each(["not ready", "failing"])(
    "limits in memory when Redis is %s",
    async (kind) => {
      if (kind === "not ready") redis.status = "reconnecting";
      else redis.eval.mockRejectedValue(new Error("lost"));
      const limiter = rateLimit({ windowSec: 60, maxRequests: 2 });
      expect((await hit(limiter)).passed).toBe(true);
      expect((await hit(limiter)).passed).toBe(true);
      expect((await hit(limiter)).status).toBe(429);
      expect((await hit(limiter, { tenantId: "t2" })).passed).toBe(true);
      // A command on a broken connection would never answer
      if (kind === "not ready") expect(redis.eval).not.toHaveBeenCalled();
    },
  );

  it("does not extend a block while the client keeps trying", async () => {
    vi.useFakeTimers();
    redis.status = "end";
    const limiter = rateLimit({ windowSec: 60, maxRequests: 1 });
    expect((await hit(limiter)).passed).toBe(true);
    for (let i = 0; i < 5; i++) {
      vi.advanceTimersByTime(10_000);
      expect((await hit(limiter)).status).toBe(429);
    }
    vi.advanceTimersByTime(10_000);
    expect((await hit(limiter)).passed).toBe(true);
  });

  it("refuses requests when failClosed is set", async () => {
    redis.status = "end";
    const result = await hit(
      rateLimit({ windowSec: 60, maxRequests: 1, failClosed: true }),
    );
    expect(result.status).toBe(503);
    expect(result.passed).toBe(false);
  });
});

// Runs the script for real, e.g. TEST_REDIS_URL=redis://localhost:6379
describe.skipIf(!process.env.TEST_REDIS_URL)("script on a real Redis", () => {
  it("is atomic, ignores rejected requests and frees slots", async () => {
    const client = new Redis(process.env.TEST_REDIS_URL!);
    const key = `test:rl:${randomUUID()}`;
    const run = (now: number) =>
      client.eval(SLIDING_WINDOW_SCRIPT, 1, key, now, 1000, 3, randomUUID());
    try {
      const results = (await Promise.all(
        Array.from({ length: 10 }, () => run(5000)),
      )) as number[][];
      expect(results.filter(([allowed]) => allowed === 1)).toHaveLength(3);
      expect(await run(5400)).toEqual([0, 3, 600]);
      expect(await run(6000)).toEqual([1, 1, 0]);
      expect(await client.pttl(key)).toBeGreaterThan(0);
    } finally {
      await client.del(key);
      await client.quit();
    }
  });
});
