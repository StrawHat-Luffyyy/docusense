import { describe, it, expect, vi } from "vitest";
import request from "supertest";

const mocks = vi.hoisted(() => ({
  documentWheres: [] as any[],
}));
vi.mock("@clerk/express", () => ({
  clerkMiddleware: () => (_req: any, _res: any, next: any) => next(),
  getAuth: () => ({ userId: "u1", orgId: "org_1", orgRole: "org:member" }),
  clerkClient: {},
}));
vi.mock("../../config/database.js", () => {
  const record =
    (result: unknown) =>
    async ({ where }: any) => {
      mocks.documentWheres.push(where);
      return result;
    };
  return {
    db: {
      user: { findUnique: async () => ({ id: "u1" }) },
      organization: { findUnique: async () => ({ id: "tenant-1" }) },
      organizationMember: { findUnique: async () => ({ role: "MEMBER" }) },
      document: {
        count: record(2),
        aggregate: record({ _sum: { sizeBytes: 30, pageCount: null } }),
        groupBy: record([{ status: "INDEXED", _count: { _all: 2 } }]),
        findMany: record([]),
      },
      documentChunk: { count: async () => 7 },
      tenantUsage: { findUnique: async () => null },
      userUsage: {
        findUnique: async ({ where }: any) =>
          where.userId === "u1" && { queryCount: 3, periodStart: new Date() },
      },
    },
    withRetry: (fn: () => unknown) => fn(),
  };
});
vi.mock("../../config/redis.js", () => ({
  redis: { status: "end" },
  getRedisConnectionOptions: () => ({}),
}));
vi.mock("../../queues/ingestion.queue.js", () => ({
  enqueueDocumentProcessing: vi.fn(),
}));

const { createApp } = await import("../../app.js");
const { aiConfig } = await import("../../config/ai.js");
const { usageService } = await import("../../services/usage.service.js");
const app = createApp();

describe("analytics and usage", () => {
  it("reports the configured models and limit, for this tenant only", async () => {
    const res = await request(app).get("/api/analytics");
    expect(res.status).toBe(200);
    expect(res.body.infrastructure).toMatchObject({
      embeddingModel: aiConfig.embeddingModel,
      llmModel: aiConfig.chatModel,
      vectorDimensions: aiConfig.embeddingDimensions,
      chunkingStrategy: "Recursive text splitting (page-aware)",
    });
    expect(res.body.usage).toMatchObject({
      queryCount: 0,
      queryLimit: usageService.QUERY_LIMIT,
      userQueryCount: 3,
      userQueryLimit: usageService.USER_QUERY_LIMIT,
      processedCount: 0,
      documentLimit: usageService.DOCUMENT_LIMIT,
      documentCount: 0,
    });
    expect(mocks.documentWheres).toHaveLength(4);
    for (const where of mocks.documentWheres) {
      expect(where).toEqual({
        organizationId: "tenant-1",
        status: { not: "DELETED" },
      });
    }
  });

  it("reports usage with the shared limit", async () => {
    const res = await request(app).get("/api/usage");
    expect(res.body).toMatchObject({
      usage: { queryCount: 0, documentCount: 0 },
      limit: usageService.QUERY_LIMIT,
    });
  });
});
