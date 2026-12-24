import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";
import { Writable } from "stream";

// The real logger, writing to memory, so the tests see what would be logged
const logged = vi.hoisted(() => ({ lines: [] as string[] }));
vi.mock("../../utils/logger.js", async () => {
  const { default: pino } = await import("pino");
  const sink = new Writable({
    write(chunk, _encoding, done) {
      logged.lines.push(chunk.toString());
      done();
    },
  });
  return { logger: pino({ level: "debug" }, sink) };
});

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  documentFindUnique: vi.fn(),
  redis: { status: "end", connect: vi.fn(), ping: vi.fn(), eval: vi.fn() },
}));
vi.mock("@clerk/express", () => ({
  clerkMiddleware: () => (_req: any, _res: any, next: any) => next(),
  getAuth: mocks.auth,
  clerkClient: {},
}));
vi.mock("../../config/database.js", () => ({
  db: { document: { findUnique: mocks.documentFindUnique } },
  withRetry: (fn: () => unknown) => fn(),
}));
vi.mock("../../config/redis.js", () => ({
  redis: mocks.redis,
  getRedisConnectionOptions: () => ({}),
}));
vi.mock("../../queues/ingestion.queue.js", () => ({
  enqueueDocumentProcessing: vi.fn(),
}));

const { createApp } = await import("../../app.js");
const app = createApp();

describe("createApp", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    logged.lines.length = 0;
    mocks.auth.mockReturnValue({});
  });

  it("answers malformed JSON with a 400 that hides parser details", async () => {
    const res = await request(app)
      .post("/api/auth/sync")
      .set("Content-Type", "application/json")
      .send('{"secretish": ');
    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      error: "Malformed request",
      code: "INVALID_REQUEST",
    });
  });

  it("does not log the body of a request it cannot read", async () => {
    const question = "what does my contract say about ".repeat(20);
    const res = await request(app)
      .post("/api/chat")
      .set("Content-Type", "application/json")
      .send(`{"message":"${question}`);
    expect(res.status).toBe(400);
    expect(logged.lines.join("")).toContain("Request Error");
    expect(logged.lines.join("")).not.toContain(question.slice(0, 100));
  });

  it("answers unknown and removed routes with a JSON 404", async () => {
    for (const path of ["/nope", "/api/test-error", "/api/protected"]) {
      const res = await request(app).get(path);
      expect(res.status).toBe(404);
      expect(res.body).toEqual({ error: "Not found", code: "NOT_FOUND" });
    }
    expect((await request(app).post("/api/admin-only")).status).toBe(404);
  });

  it("does not send the message of an unexpected error, but logs it", async () => {
    mocks.documentFindUnique.mockRejectedValue(
      new Error("connect to db-host.internal failed"),
    );
    const res = await request(app).get(
      `/api/public/documents/${"a".repeat(64)}`,
    );
    expect(res.status).toBe(500);
    expect(res.body).toEqual({
      error: "Something went wrong. Please try again.",
      code: "INTERNAL_ERROR",
    });
    expect(logged.lines.join("")).toContain("db-host.internal");
  });

  it("keeps credentials, sharing tokens and query strings out of the logs", async () => {
    const token = "b".repeat(64);
    mocks.documentFindUnique.mockResolvedValue(null);
    await request(app)
      .get(`/api/public/documents/${token}?__clerk_handshake=query-secret`)
      .set("Authorization", "Bearer header-secret")
      .set("Cookie", "__session=cookie-secret")
      .set("svix-signature", "svix-secret")
      .set("Referer", `https://web.example/shared/${token}`);

    const output = logged.lines.join("");
    expect(output).toContain("/api/public/documents/[redacted]");
    expect(output).not.toContain(token);
    expect(output).not.toMatch(/(header|cookie|svix|query)-secret/);
  });

  it("accepts a safe correlation id and replaces an unsafe one", async () => {
    const ok = await request(app)
      .get("/nope")
      .set("X-Correlation-ID", "req-1.a_b");
    expect(ok.headers["x-correlation-id"]).toBe("req-1.a_b");

    for (const bad of ["a".repeat(65), 'x" injected', "<script>"]) {
      const res = await request(app).get("/nope").set("X-Correlation-ID", bad);
      expect(res.headers["x-correlation-id"]).toMatch(/^[0-9a-f-]{36}$/);
    }
  });

  it("only allows known origins", async () => {
    const good = await request(app)
      .get("/nope")
      .set("Origin", "http://localhost:3000");
    expect(good.headers["access-control-allow-origin"]).toBe(
      "http://localhost:3000",
    );
    const bad = await request(app)
      .get("/nope")
      .set("Origin", "https://evil.example");
    expect(bad.headers["access-control-allow-origin"]).toBeUndefined();
  });
});
