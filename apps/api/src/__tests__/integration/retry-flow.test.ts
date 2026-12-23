import {
  describe,
  it,
  expect,
  vi,
  beforeAll,
  beforeEach,
  afterAll,
} from "vitest";
import request from "supertest";
import { randomUUID } from "crypto";
import type { Job, Worker } from "bullmq";
import type { IngestionJob } from "../../queues/ingestion.queue.js";
import { FILE_TYPES } from "../../services/extract.types.js";
import { makeDocx } from "../helpers/docx.js";

/**
 * From the retry button to an indexed document: the real route and the real
 * worker function on one in-memory database. With TEST_REDIS_URL the jobs also
 * go through a real BullMQ queue, otherwise they start directly.
 */
const redisUrl = process.env.TEST_REDIS_URL;

const mocks = vi.hoisted(() => ({
  s3: { getObjectSize: vi.fn(), getObjectBuffer: vi.fn() },
  createEmbeddings: vi.fn(),
  runDirectly: vi.fn(),
}));
vi.mock("@clerk/express", () => ({
  clerkMiddleware: () => (_req: any, _res: any, next: any) => next(),
  getAuth: () => ({ userId: "user_a", orgId: "org_a", orgRole: "org:member" }),
  clerkClient: {},
}));
vi.mock("../../config/database.js", async () => {
  const { createFakeDb } = await import("../helpers/fakeDb.js");
  const fake = createFakeDb();
  return { db: fake.db, fake, withRetry: (fn: () => unknown) => fn() };
});
vi.mock("../../config/redis.js", () => {
  const url = new URL(process.env.TEST_REDIS_URL ?? "redis://localhost:6379");
  return {
    redis: { status: "end" },
    getRedisConnectionOptions: () => ({
      host: url.hostname,
      port: Number(url.port || 6379),
      db: Number(url.pathname.slice(1)) || 0,
      maxRetriesPerRequest: null,
    }),
  };
});
vi.mock("../../queues/ingestion.queue.js", async (importOriginal) =>
  process.env.TEST_REDIS_URL
    ? importOriginal()
    : { enqueueDocumentProcessing: mocks.runDirectly },
);
vi.mock("../../services/s3.service.js", () => ({ s3Service: mocks.s3 }));
vi.mock("../../services/embedding.service.js", () => ({
  embeddingService: { createEmbeddings: mocks.createEmbeddings },
}));
vi.mock("../../services/pinecone.service.js", () => ({
  pineconeService: { deleteDocumentVectors: vi.fn(), upsertChunks: vi.fn() },
}));

const { createApp } = await import("../../app.js");
const { fake } = (await import("../../config/database.js")) as any;
const { processDocument } = await import("../../workers/process-document.js");
const app = createApp();

const DOC = randomUUID();
const stored = () => fake.rows("document")[0];
const retry = () => request(app).post(`/api/documents/${DOC}/process`);
const waitForStatus = (status: string) =>
  vi.waitFor(() => expect(stored().status).toBe(status), { timeout: 15_000 });
const storeFile = (file: Buffer) => {
  mocks.s3.getObjectSize.mockResolvedValue(file.length);
  mocks.s3.getObjectBuffer.mockResolvedValue(file);
};

let worker: Worker | undefined;
beforeAll(async () => {
  if (!redisUrl) return;
  const { Worker } = await import("bullmq");
  const { INGESTION_QUEUE_NAME } =
    await import("../../queues/ingestion.queue.js");
  const { getRedisConnectionOptions } = await import("../../config/redis.js");
  worker = new Worker(INGESTION_QUEUE_NAME, processDocument, {
    connection: getRedisConnectionOptions(),
  });
});
afterAll(async () => {
  if (!redisUrl) return;
  await worker?.close();
  const { ingestionQueue } = await import("../../queues/ingestion.queue.js");
  await ingestionQueue.close();
});

beforeEach(() => {
  fake.reset();
  mocks.runDirectly.mockImplementation(async (data: IngestionJob) => {
    const job = { data, attemptsMade: 0, opts: { attempts: 1 } };
    void processDocument(job as Job<IngestionJob>).catch(() => {});
  });
  mocks.createEmbeddings.mockImplementation(async (texts: string[]) =>
    texts.map(() => [1]),
  );
  const file = makeDocx(["The answer is 42."]);
  storeFile(file);
  fake.seed("organization", {
    id: "tenant-a",
    clerkOrgId: "org_a",
    slug: "a",
    name: "a",
  });
  fake.seed("document", {
    id: DOC,
    organizationId: "tenant-a",
    filename: "answer.docx",
    mimeType: FILE_TYPES.docx,
    sizeBytes: file.length,
    storageKey: "key",
  });
});

describe("retrying a document", () => {
  it("indexes a document whose first job failed for good", async () => {
    // The same size, so that only the worker can notice
    storeFile(Buffer.alloc(stored().sizeBytes, "x"));
    expect((await retry()).status).toBe(202);
    await waitForStatus("FAILED");
    expect(stored().processingError).toContain("not a valid Word document");

    storeFile(makeDocx(["The answer is 42."]));
    expect((await retry()).status).toBe(202);
    await waitForStatus("INDEXED");
    expect(stored()).toMatchObject({
      processingError: null,
      pageCount: null,
      chunkCount: 1,
    });
    expect(fake.rows("documentChunk")).toHaveLength(1);
  }, 40_000);

  it("can fail and be retried several times", async () => {
    storeFile(Buffer.alloc(stored().sizeBytes, "x"));
    for (let i = 0; i < 3; i++) {
      expect((await retry()).status).toBe(202);
      await waitForStatus("FAILED");
    }
  }, 60_000);

  it("says that a file which never arrived must be uploaded again", async () => {
    mocks.s3.getObjectSize.mockResolvedValue(null);

    const pending = await retry();
    expect(pending.status).toBe(400);
    expect(pending.body).toEqual({
      error: "The file never arrived in storage. Please upload it again.",
      code: "FILE_MISSING",
    });
    // It may be a real upload that is still running
    expect(stored().status).toBe("PENDING");

    Object.assign(stored(), { status: "FAILED", processingError: "old" });
    expect((await retry()).body.code).toBe("FILE_MISSING");
    expect(stored().processingError).toContain("upload it again");
  });
});
