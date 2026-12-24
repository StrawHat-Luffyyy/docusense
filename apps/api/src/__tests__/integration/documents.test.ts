import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";
import { randomUUID } from "crypto";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  enqueue: vi.fn(),
  findQueued: vi.fn(),
  deleteDocumentVectors: vi.fn(),
  s3: {
    createPresignedPutUrl: vi.fn(),
    getObjectSize: vi.fn(),
    copyObject: vi.fn(),
    deleteObject: vi.fn(),
  },
}));
vi.mock("@clerk/express", () => ({
  clerkMiddleware: () => (_req: any, _res: any, next: any) => next(),
  getAuth: mocks.auth,
  clerkClient: {},
}));
vi.mock("../../config/database.js", async () => {
  const { createFakeDb } = await import("../helpers/fakeDb.js");
  const fake = createFakeDb();
  return { db: fake.db, fake, withRetry: (fn: () => unknown) => fn() };
});
// Not ready: the limiter uses its in-memory window
vi.mock("../../config/redis.js", () => ({
  redis: { status: "end" },
  getRedisConnectionOptions: () => ({}),
}));
vi.mock("../../queues/ingestion.queue.js", () => ({
  enqueueDocumentProcessing: mocks.enqueue,
  findQueuedDocumentIds: mocks.findQueued,
}));
vi.mock("../../services/s3.service.js", () => ({ s3Service: mocks.s3 }));
vi.mock("../../services/pinecone.service.js", () => ({
  pineconeService: { deleteDocumentVectors: mocks.deleteDocumentVectors },
}));

const { createApp } = await import("../../app.js");
const { fake } = (await import("../../config/database.js")) as any;
const { resetMemoryFallbackStore } =
  await import("../../middleware/rateLimit.middleware.js");
const app = createApp();

const TENANT = "tenant-a";
const OTHER_TENANT = "tenant-b";
const DOC = randomUUID();

const signIn = (orgRole: string | null = "org:admin", org = "a") =>
  mocks.auth.mockReturnValue({
    userId: `user_${org}`,
    orgId: `org_${org}`,
    orgRole,
  });

const seedDocument = (over: Record<string, unknown> = {}) =>
  fake.seed("document", {
    id: DOC,
    organizationId: TENANT,
    filename: "report.pdf",
    mimeType: "application/pdf",
    sizeBytes: 1000,
    storageKey: `${TENANT}/documents/${DOC}/report.pdf`,
    ...over,
  });
const storedDocument = () =>
  fake.rows("document").find((row: any) => row.id === DOC);
const usage = () => fake.rows("tenantUsage")[0];

beforeEach(() => {
  vi.resetAllMocks();
  fake.reset();
  resetMemoryFallbackStore();
  for (const org of ["a", "b"]) {
    fake.seed("user", { id: `user_${org}`, email: `${org}@example.com` });
    fake.seed("organization", {
      id: `tenant-${org}`,
      clerkOrgId: `org_${org}`,
      slug: org,
      name: org,
    });
  }
  mocks.s3.createPresignedPutUrl.mockResolvedValue("https://storage/put");
  mocks.s3.getObjectSize.mockResolvedValue(1000);
  mocks.s3.copyObject.mockResolvedValue(undefined);
  mocks.s3.deleteObject.mockResolvedValue(undefined);
  signIn();
});

type Route = ["get" | "post" | "patch" | "delete", string, object?];
const ROUTES: Route[] = [
  ["get", "/api/documents"],
  [
    "post",
    "/api/documents/upload/init",
    { filename: "a.pdf", contentType: "application/pdf", sizeBytes: 10 },
  ],
  ["post", `/api/documents/${DOC}/process`, {}],
  ["patch", `/api/documents/${DOC}/share`, { isPublic: true }],
  ["delete", `/api/documents/${DOC}`],
];
const call = ([method, path, body]: (typeof ROUTES)[number]) =>
  request(app)
    [method](path)
    .send(body as any);

describe("access to document routes", () => {
  it.each(ROUTES)("%s %s needs a session (401)", async (...route) => {
    seedDocument();
    mocks.auth.mockReturnValue({});
    expect((await call(route)).status).toBe(401);
  });

  it.each(ROUTES)("%s %s needs an organization (403)", async (...route) => {
    seedDocument();
    mocks.auth.mockReturnValue({ userId: "user_a" });
    expect((await call(route)).status).toBe(403);
  });

  it.each(ROUTES.slice(2))(
    "%s %s answers 404 for another tenant's document and changes nothing",
    async (...route) => {
      seedDocument({ organizationId: OTHER_TENANT });
      const before = { ...storedDocument() };
      const res = await call(route);
      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: "Document not found",
        code: "NOT_FOUND",
      });
      expect(storedDocument()).toEqual(before);
      expect(mocks.s3.deleteObject).not.toHaveBeenCalled();
      expect(mocks.deleteDocumentVectors).not.toHaveBeenCalled();
      expect(mocks.enqueue).not.toHaveBeenCalled();
    },
  );

  it("lists only the caller's documents, with the processing error", async () => {
    seedDocument({
      status: "FAILED",
      processingError: "No text found",
      shareIncludesFile: true,
    });
    seedDocument({ id: randomUUID(), organizationId: OTHER_TENANT });
    seedDocument({ id: randomUUID(), status: "DELETED" });
    const res = await request(app).get("/api/documents");
    expect(res.body.documents).toHaveLength(1);
    expect(res.body.documents[0]).toMatchObject({
      id: DOC,
      processingError: "No text found",
      shareIncludesFile: true,
    });
  });

  it.each(ROUTES.slice(3))(
    "%s %s is refused for a member and allowed for an admin",
    async (...route) => {
      seedDocument();
      signIn("org:member");
      expect((await call(route)).status).toBe(403);
      signIn("org:admin");
      expect((await call(route)).status).toBe(200);
    },
  );

  it("uses the role of the session, not the stored one", async () => {
    seedDocument();
    fake.seed("organizationMember", {
      id: "m1",
      userId: "user_a",
      organizationId: TENANT,
      role: "ADMIN",
    });
    signIn("org:member"); // demoted in Clerk since
    expect((await request(app).delete(`/api/documents/${DOC}`)).status).toBe(
      403,
    );
    expect(storedDocument()).toBeDefined();
    expect(fake.rows("organizationMember")[0].role).toBe("MEMBER");
  });
});

describe("invalid input", () => {
  it.each([
    { contentType: "application/pdf", sizeBytes: 10 },
    { filename: { a: 1 }, contentType: "application/pdf", sizeBytes: 10 },
    { filename: "a.exe", contentType: "text/html", sizeBytes: 10 },
    { filename: "a.doc", contentType: "application/msword", sizeBytes: 10 },
    { filename: "a.pdf", contentType: "application/pdf", sizeBytes: "10" },
    { filename: "a.pdf", contentType: "application/pdf", sizeBytes: 1.5 },
    { filename: "a.pdf", contentType: "application/pdf", sizeBytes: -1 },
    {
      filename: "a.pdf",
      contentType: "application/pdf",
      sizeBytes: 50 * 1024 * 1024 + 1,
    },
  ])("rejects upload/init body %j", async (body) => {
    const res = await request(app)
      .post("/api/documents/upload/init")
      .send(body);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("INVALID_REQUEST");
    expect(fake.rows("document")).toHaveLength(0);
  });

  it.each([{}, { isPublic: "false" }, { isPublic: 1 }])(
    "rejects share body %j",
    async (body) => {
      seedDocument();
      const res = await request(app)
        .patch(`/api/documents/${DOC}/share`)
        .send(body);
      expect(res.status).toBe(400);
      expect(storedDocument().isPublic).toBe(false);
    },
  );

  it("rejects ids that are not UUIDs", async () => {
    for (const req of [
      request(app).post("/api/documents/abc/process"),
      request(app).patch("/api/documents/abc/share").send({ isPublic: true }),
      request(app).delete("/api/documents/abc"),
    ]) {
      const res = await req;
      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Invalid document ID");
    }
  });
});

describe("upload and process", () => {
  const process = () => request(app).post(`/api/documents/${DOC}/process`);

  it("signs the declared size and type, and hides storage errors", async () => {
    const body = {
      filename: "../my report.pdf",
      contentType: "application/pdf",
      sizeBytes: 1234,
    };
    const res = await request(app)
      .post("/api/documents/upload/init")
      .send(body);
    expect(res.status).toBe(200);
    expect(mocks.s3.createPresignedPutUrl).toHaveBeenCalledWith(
      `uploads/${TENANT}/documents/${res.body.documentId}/.._my_report.pdf`,
      "application/pdf",
      1234,
    );
    expect(usage().documentCount).toBe(1);

    mocks.s3.createPresignedPutUrl.mockRejectedValue(
      new Error("bad key AKIASECRET"),
    );
    const failed = await request(app)
      .post("/api/documents/upload/init")
      .send(body);
    expect(failed.status).toBe(500);
    expect(JSON.stringify(failed.body)).not.toContain("AKIASECRET");
  });

  it.each([
    "application/pdf",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "text/plain",
  ])("accepts %s and stores the type", async (contentType) => {
    const res = await request(app)
      .post("/api/documents/upload/init")
      .send({ filename: "file", contentType, sizeBytes: 10 });
    expect(res.status).toBe(200);
    expect(fake.rows("document")[0].mimeType).toBe(contentType);
  });

  it.each([".", "..", "..."])("stores a file named %s", async (filename) => {
    const res = await request(app)
      .post("/api/documents/upload/init")
      .send({ filename, contentType: "text/plain", sizeBytes: 10 });
    expect(res.body.storageKey).toBe(
      `uploads/${TENANT}/documents/${res.body.documentId}/_`,
    );
  });

  it("queues a failed document again and clears its error", async () => {
    seedDocument({ status: "FAILED", processingError: "old" });
    expect((await process()).status).toBe(202);
    expect(storedDocument()).toMatchObject({
      status: "PROCESSING",
      processingError: null,
    });
    expect(mocks.enqueue).toHaveBeenCalledWith({
      documentId: DOC,
      tenantId: TENANT,
      storageKey: storedDocument().storageKey,
    });
  });

  it("queues once when two requests arrive together", async () => {
    seedDocument();
    // Both requests read PENDING before either may continue
    let waiting = 0;
    let release!: () => void;
    const both = new Promise<void>((resolve) => (release = resolve));
    mocks.s3.getObjectSize.mockImplementation(async () => {
      if (++waiting === 2) release();
      await both;
      return 1000;
    });
    const results = await Promise.all([process(), process()]);
    expect(results.map((r) => r.status).sort()).toEqual([202, 409]);
    expect(mocks.enqueue).toHaveBeenCalledTimes(1);
  });

  it("sets the document back to FAILED when the queue is down", async () => {
    seedDocument();
    mocks.enqueue.mockRejectedValue(new Error("redis://secret-host is down"));
    const res = await process();
    expect(res.status).toBe(503);
    expect(JSON.stringify(res.body)).not.toContain("secret-host");
    expect(storedDocument().status).toBe("FAILED");
    expect(storedDocument().processingError).toMatch(/retry/);
  });

  describe("a file that was just uploaded", () => {
    // The upload link still works at this point, so the key it writes to must
    // not be the one that is read, shown and shared
    const finalKey = `${TENANT}/documents/${DOC}/report.pdf`;
    const uploadKey = `uploads/${finalKey}`;
    beforeEach(() => seedDocument({ storageKey: uploadKey }));

    it("is copied out of reach of the upload link before it is read", async () => {
      mocks.enqueue.mockImplementation(async () => {
        expect(mocks.s3.copyObject.mock.calls).toEqual([[uploadKey, finalKey]]);
      });
      expect((await process()).status).toBe(202);
      expect(mocks.enqueue).toHaveBeenCalledWith(
        expect.objectContaining({ storageKey: finalKey }),
      );
      expect(storedDocument().storageKey).toBe(finalKey);
      expect(mocks.s3.deleteObject.mock.calls).toEqual([[uploadKey]]);

      // A retry reads the same copy, whatever was uploaded since
      storedDocument().status = "FAILED";
      expect((await process()).status).toBe(202);
      expect(mocks.s3.copyObject).toHaveBeenCalledTimes(1);
    });

    it("can be retried when the copy fails", async () => {
      mocks.s3.copyObject.mockRejectedValueOnce(new Error("storage is down"));
      expect((await process()).status).toBe(503);
      expect(storedDocument()).toMatchObject({
        status: "FAILED",
        storageKey: uploadKey,
      });
      expect((await process()).status).toBe(202);
    });

    it("removes the upload even if the queue is down", async () => {
      mocks.enqueue.mockRejectedValueOnce(new Error("redis is down"));
      expect((await process()).status).toBe(503);
      expect(mocks.s3.deleteObject.mock.calls).toEqual([[uploadKey]]);
      expect(storedDocument()).toMatchObject({
        status: "FAILED",
        storageKey: finalKey,
      });
    });

    it("is not started by a request from before another one failed", async () => {
      mocks.enqueue.mockRejectedValueOnce(new Error("redis is down"));
      mocks.s3.getObjectSize.mockImplementationOnce(async () => {
        expect((await process()).status).toBe(503);
        mocks.s3.copyObject.mockRejectedValue(new Error("NoSuchKey"));
        return storedDocument().sizeBytes;
      });
      expect((await process()).status).toBe(409);
      expect(storedDocument().storageKey).toBe(finalKey);
      expect((await process()).status).toBe(202);
    });

    it("is removed with the document after a crash before the copy", async () => {
      Object.assign(storedDocument(), {
        status: "PROCESSING",
        storageKey: finalKey,
      });
      const res = await request(app).delete(`/api/documents/${DOC}`);
      expect(res.status).toBe(200);
      expect(mocks.s3.deleteObject.mock.calls).toEqual([
        [finalKey],
        [uploadKey],
      ]);
    });

    it("leaves no copy behind when the document is deleted meanwhile", async () => {
      mocks.s3.copyObject.mockImplementation(async () => {
        await request(app).delete(`/api/documents/${DOC}`);
        mocks.s3.deleteObject.mockClear();
      });
      expect((await process()).status).toBe(404);
      expect(mocks.s3.deleteObject).toHaveBeenCalledWith(finalKey);
      expect(mocks.enqueue).not.toHaveBeenCalled();
    });

    it("is found by a delete that started before the copy", async () => {
      // Processing starts right after the delete has loaded the document
      const { updateMany } = fake.db.document;
      vi.spyOn(fake.db.document, "updateMany").mockImplementationOnce(
        async (args: any) => {
          expect((await process()).status).toBe(202);
          mocks.s3.deleteObject.mockClear();
          return updateMany(args);
        },
      );
      const res = await request(app).delete(`/api/documents/${DOC}`);
      expect(res.status).toBe(200);
      expect(mocks.s3.deleteObject).toHaveBeenCalledWith(finalKey);
    });
  });

  it.each([
    ["differs from the declared size", 1000, 1001],
    ["is over 50MB", 50 * 1024 * 1024 + 1, 50 * 1024 * 1024 + 1],
  ])(
    "rejects and deletes a file that %s",
    async (_name, sizeBytes, storedSize) => {
      seedDocument({ sizeBytes });
      mocks.s3.getObjectSize.mockResolvedValue(storedSize);
      const res = await process();
      expect(res.status).toBe(400);
      expect(res.body.code).toBe("FILE_SIZE_MISMATCH");
      expect(mocks.s3.deleteObject).toHaveBeenCalledWith(
        storedDocument().storageKey,
      );
      expect(storedDocument().status).toBe("FAILED");
      expect(mocks.enqueue).not.toHaveBeenCalled();
    },
  );

  it("rejects a document that was never uploaded or is already indexed", async () => {
    seedDocument();
    mocks.s3.getObjectSize.mockResolvedValue(null);
    expect((await process()).body.code).toBe("FILE_MISSING");
    storedDocument().status = "INDEXED";
    expect((await process()).status).toBe(409);
    storedDocument().status = "DELETED";
    expect((await process()).status).toBe(404);
  });
});

describe("monthly document limit", () => {
  const PROCESS = `/api/documents/${DOC}/process`;
  const useUp = () =>
    fake.seed("tenantUsage", { tenantId: TENANT, processedCount: 50 });

  it("refuses an upload before anything is stored", async () => {
    useUp();
    const res = await request(app).post("/api/documents/upload/init").send({
      filename: "a.pdf",
      contentType: "application/pdf",
      sizeBytes: 10,
    });
    expect(res.status).toBe(429);
    expect(res.body.code).toBe("DOCUMENT_LIMIT");
    expect(fake.rows("document")).toEqual([]);
    expect(mocks.s3.createPresignedPutUrl).not.toHaveBeenCalled();
  });

  it("does not start a document that arrives too late, and says why", async () => {
    useUp();
    seedDocument({ status: "PENDING" });
    const res = await request(app).post(PROCESS);
    expect(res.status).toBe(429);
    expect(res.body.code).toBe("DOCUMENT_LIMIT");
    expect(mocks.enqueue).not.toHaveBeenCalled();
    expect(storedDocument()).toMatchObject({
      status: "FAILED",
      processingError: expect.stringContaining("all 50 documents"),
      countedAt: null,
    });

    // Next month it can be started, and counts then
    usage().periodStart = new Date(0);
    expect((await request(app).post(PROCESS)).status).toBe(202);
    expect(usage().processedCount).toBe(1);
  });

  it("counts a document once, however often it is tried again", async () => {
    seedDocument({ status: "PENDING" });
    mocks.enqueue.mockRejectedValueOnce(new Error("queue down"));
    expect((await request(app).post(PROCESS)).status).toBe(503);
    expect((await request(app).post(PROCESS)).status).toBe(202);
    expect(usage().processedCount).toBe(1);
  });

  it("counts a file that first arrived with the wrong size", async () => {
    // Otherwise a FAILED document would be a way around the limit
    seedDocument({ status: "PENDING" });
    mocks.s3.getObjectSize.mockResolvedValueOnce(5);
    expect((await request(app).post(PROCESS)).status).toBe(400);
    expect((await request(app).post(PROCESS)).status).toBe(202);
    expect(usage().processedCount).toBe(1);
  });

  it("does not give a document back when it is deleted", async () => {
    seedDocument({ status: "PENDING" });
    await request(app).post(PROCESS);
    storedDocument().status = "INDEXED";
    expect((await request(app).delete(`/api/documents/${DOC}`)).status).toBe(
      200,
    );
    expect(usage().processedCount).toBe(1);
  });
});

describe("delete", () => {
  const remove = () => request(app).delete(`/api/documents/${DOC}`);
  const seedChunks = () => {
    for (const id of ["c1", "c2"]) {
      fake.seed("documentChunk", { id, documentId: DOC });
    }
  };

  it("removes vectors, file, rows and lowers the document count", async () => {
    seedDocument({ status: "INDEXED" });
    seedChunks();
    fake.seed("tenantUsage", { tenantId: TENANT, documentCount: 2 });
    const { storageKey } = storedDocument();

    expect((await remove()).status).toBe(200);
    expect(mocks.deleteDocumentVectors).toHaveBeenCalledWith(TENANT, DOC, [
      "c1",
      "c2",
    ]);
    expect(mocks.s3.deleteObject).toHaveBeenCalledWith(storageKey);
    expect(fake.rows("document")).toHaveLength(0);
    expect(usage().documentCount).toBe(1);
    expect((await remove()).status).toBe(404);
  });

  it("works without a usage row and never counts below zero", async () => {
    seedDocument();
    expect((await remove()).status).toBe(200);

    seedDocument();
    fake.seed("tenantUsage", { tenantId: TENANT, documentCount: 0 });
    expect((await remove()).status).toBe(200);
    expect(usage().documentCount).toBe(0);
  });

  it("marks the document DELETED before touching vectors", async () => {
    seedDocument({ status: "PROCESSING" });
    seedChunks();
    let statusDuringCleanup;
    mocks.deleteDocumentVectors.mockImplementation(async () => {
      statusDuringCleanup = storedDocument().status;
    });
    expect((await remove()).status).toBe(200);
    expect(statusDuringCleanup).toBe("DELETED");
  });

  it("keeps file and row when vectors cannot be removed, and can be retried", async () => {
    seedDocument({ status: "PROCESSING" });
    seedChunks();
    mocks.deleteDocumentVectors.mockRejectedValueOnce(new Error("down"));
    expect((await remove()).status).toBe(500);
    expect(mocks.s3.deleteObject).not.toHaveBeenCalled();
    expect(storedDocument().status).toBe("FAILED");

    expect((await remove()).status).toBe(200);
  });

  it("does not call a processed document pending when that happens", async () => {
    // It would be cleaned up as an abandoned upload, without its vectors
    seedDocument();
    seedChunks();
    mocks.deleteDocumentVectors.mockRejectedValueOnce(new Error("down"));
    expect((await remove()).status).toBe(500);
    expect(storedDocument().status).toBe("FAILED");
  });

  it("finishes a delete that a crash left half done", async () => {
    seedDocument({ status: "DELETED" });
    expect((await remove()).status).toBe(200);
    expect(fake.rows("document")).toHaveLength(0);
  });

  it("still removes the row when the file cannot be deleted", async () => {
    seedDocument();
    mocks.s3.deleteObject.mockRejectedValue(new Error("AccessDenied"));
    expect((await remove()).status).toBe(200);
    expect(fake.rows("document")).toHaveLength(0);
  });
});

describe("documents whose job was lost", () => {
  const MINUTE = 60 * 1000;
  const list = async () => {
    const res = await request(app).get("/api/documents");
    expect(res.status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 20)); // not awaited there
  };
  const seedProcessing = (minutes: number) =>
    seedDocument({
      status: "PROCESSING",
      createdAt: new Date(),
      updatedAt: new Date(Date.now() - minutes * MINUTE),
    });
  beforeEach(() => {
    mocks.findQueued.mockReset().mockResolvedValue(new Set());
    mocks.s3.getObjectSize.mockResolvedValue(1000);
  });

  it("fail after 10 minutes, so that they can be tried again", async () => {
    seedProcessing(11);
    const { storageKey } = storedDocument();
    await list();
    expect(storedDocument()).toMatchObject({
      status: "FAILED",
      processingError: "Processing was interrupted. Please try again.",
      storageKey,
    });
    const retry = await request(app).post(`/api/documents/${DOC}/process`);
    expect(retry.status).toBe(202);
  });

  it("point to the upload again when the file was never moved", async () => {
    seedProcessing(11);
    const { storageKey } = storedDocument();
    mocks.s3.getObjectSize.mockImplementation(async (key: string) =>
      key.startsWith("uploads/") ? 1000 : null,
    );
    await list();
    expect(storedDocument()).toMatchObject({
      status: "FAILED",
      storageKey: `uploads/${storageKey}`,
    });
  });

  it("are left alone while a job exists, and not looked up again soon", async () => {
    seedProcessing(11);
    mocks.findQueued.mockResolvedValue(new Set([DOC]));
    await list();
    await list();
    expect(storedDocument().status).toBe("PROCESSING");
    expect(mocks.findQueued).toHaveBeenCalledTimes(1);
  });

  it("are left alone when they are new or the queue is away", async () => {
    seedProcessing(9);
    await list();
    expect(mocks.findQueued).not.toHaveBeenCalled();

    storedDocument().updatedAt = new Date(Date.now() - 11 * MINUTE);
    mocks.findQueued.mockRejectedValue(new Error("Redis is away"));
    await list();
    expect(storedDocument().status).toBe("PROCESSING");
  });
});

describe("abandoned uploads", () => {
  const HOUR = 60 * 60 * 1000;
  const list = async () =>
    (await request(app).get("/api/documents")).body.documents.map(
      (doc: any) => doc.id,
    );
  const seedAged = (hours: number, over: Record<string, unknown> = {}) =>
    seedDocument({ createdAt: new Date(Date.now() - hours * HOUR), ...over });

  beforeEach(() => {
    mocks.s3.deleteObject.mockResolvedValue(undefined);
    fake.seed("tenantUsage", { tenantId: TENANT, documentCount: 2 });
  });

  it("removes row, file and count after 24 hours", async () => {
    seedAged(25);
    const { storageKey } = storedDocument();
    expect(await list()).toEqual([]);
    expect(fake.rows("document")).toHaveLength(0);
    expect(mocks.s3.deleteObject).toHaveBeenCalledExactlyOnceWith(storageKey);
    expect(usage().documentCount).toBe(1);
  });

  it.each([
    ["younger", 23, {}],
    ["failed", 99, { status: "FAILED" }],
    ["processing", 99, { status: "PROCESSING" }],
    ["indexed", 99, { status: "INDEXED" }],
    ["another tenant's", 99, { organizationId: OTHER_TENANT }],
  ])("keeps a document that is %s", async (_name, hours, over) => {
    seedAged(hours, over);
    await list();
    expect(storedDocument()).toBeDefined();
    expect(mocks.s3.deleteObject).not.toHaveBeenCalled();
    expect(usage().documentCount).toBe(2);
  });

  it("keeps everything when processing starts just before", async () => {
    seedAged(25);
    // The clean-up has found the document when /process takes it
    const transaction = vi
      .spyOn(fake.db, "$transaction")
      .mockImplementationOnce(async (work: any) => {
        storedDocument().status = "PROCESSING";
        return work(fake.db);
      });
    expect(await list()).toEqual([DOC]);
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(mocks.s3.deleteObject).not.toHaveBeenCalled();
    expect(usage().documentCount).toBe(2);
    transaction.mockRestore();
  });

  it("does not start processing when the clean-up was first", async () => {
    seedAged(25);
    mocks.s3.getObjectSize.mockImplementation(async () => {
      await list(); // removes it after /process has read the row
      return 1000;
    });
    const res = await request(app).post(`/api/documents/${DOC}/process`);
    expect(res.status).toBe(409);
    expect(mocks.enqueue).not.toHaveBeenCalled();
    expect(usage().documentCount).toBe(1);
  });

  it("counts a document once when two lists load together", async () => {
    seedAged(25);
    await Promise.all([list(), list()]);
    expect(usage().documentCount).toBe(1);
  });

  it("still lists documents when storage or the clean-up fails", async () => {
    seedAged(25);
    mocks.s3.deleteObject.mockRejectedValue(new Error("AccessDenied"));
    expect(await list()).toEqual([]);

    seedAged(25);
    vi.spyOn(fake.db, "$transaction").mockRejectedValueOnce(new Error("down"));
    expect(await list()).toEqual([DOC]);
  });
});

describe("public links", () => {
  it("works while shared, without a session, and stops when revoked", async () => {
    seedDocument({ status: "INDEXED" });
    const share = (isPublic: boolean) =>
      request(app).patch(`/api/documents/${DOC}/share`).send({ isPublic });
    const token = (await share(true)).body.document.sharingToken;
    expect(token).toMatch(/^[0-9a-f]{64}$/);

    mocks.auth.mockReturnValue({});
    const path = `/api/public/documents/${token}`;
    const open = await request(app).get(path);
    expect(open.status).toBe(200);
    expect(open.body.document.workspaceName).toBe("a");
    expect(open.body.document).not.toHaveProperty("id");
    expect(open.body.document).not.toHaveProperty("storageKey");

    signIn();
    await share(false);
    expect((await request(app).get(path)).status).toBe(404);
  });

  it("does not bring back a link that is revoked at the same moment", async () => {
    const share = (isPublic: boolean) =>
      request(app).patch(`/api/documents/${DOC}/share`).send({ isPublic });
    seedDocument({ isPublic: true, sharingToken: "leaked" });
    // The revoke finishes after the other request has read the document
    const { updateMany } = fake.db.document;
    const update = vi
      .spyOn(fake.db.document, "updateMany")
      .mockImplementationOnce(async (args: any) => {
        expect((await share(false)).status).toBe(200);
        return updateMany(args);
      });

    expect((await share(true)).status).toBe(409);
    expect(storedDocument()).toMatchObject({
      isPublic: false,
      sharingToken: null,
    });
    update.mockRestore();
  });
});

describe("signing in", () => {
  it("asks Clerk at most 20 times a minute for one user", async () => {
    const results: number[] = [];
    for (let i = 0; i < 21; i++) {
      // A new workspace each time does not help
      mocks.auth.mockReturnValue({ userId: "user_a", orgId: `org_${i}` });
      results.push((await request(app).post("/api/auth/sync").send({})).status);
    }
    expect(results.filter((status) => status === 200)).toHaveLength(20);
    expect(results.at(-1)).toBe(429);
  });
});

describe("rate limits", () => {
  it("counts per tenant, so one tenant cannot block another", async () => {
    const init = () =>
      request(app).post("/api/documents/upload/init").send({
        filename: "a.pdf",
        contentType: "application/pdf",
        sizeBytes: 10,
      });
    // Three full batches of the web app fit into one minute
    for (let i = 0; i < 30; i++) expect((await init()).status).toBe(200);
    const blocked = await init();
    expect(blocked.status).toBe(429);
    expect(blocked.body.code).toBe("RATE_LIMITED");
    signIn("org:admin", "b");
    expect((await init()).status).toBe(200);
  });

  it("limits process, share, delete and the public route", async () => {
    const statuses = async (n: number, send: () => PromiseLike<any>) => {
      let last;
      for (let i = 0; i < n; i++) last = await send();
      return last.status;
    };
    const id = randomUUID();
    expect(
      await statuses(41, () =>
        request(app).post(`/api/documents/${id}/process`),
      ),
    ).toBe(429);
    expect(
      await statuses(31, () => request(app).delete(`/api/documents/${id}`)),
    ).toBe(429);
    expect(
      await statuses(1, () => request(app).patch(`/api/documents/${id}/share`)),
    ).toBe(429);
    expect(
      await statuses(61, () => request(app).get("/api/public/documents/x")),
    ).toBe(429);
  });

  it("ignores X-Forwarded-For when no proxy is trusted", async () => {
    let last;
    for (let i = 0; i < 61; i++) {
      last = await request(app)
        .get("/api/public/documents/x")
        .set("X-Forwarded-For", `10.0.0.${i}`);
    }
    expect(last!.status).toBe(429);
  });
});
