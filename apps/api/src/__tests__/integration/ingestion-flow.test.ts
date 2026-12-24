import { describe, it, expect, vi, beforeEach } from "vitest";
import { createRequire } from "module";
import { readFileSync } from "fs";
import path from "path";
import { ApiError } from "@google/genai";
import { UnrecoverableError, type Job } from "bullmq";
import type { IngestionJob } from "../../queues/ingestion.queue.js";
import { FILE_TYPES } from "../../services/extract.types.js";
import { makeDocx } from "../helpers/docx.js";

/**
 * Runs the real processDocument, including PDF parsing and chunking. The
 * database, S3, Gemini and Pinecone are small in-memory stand-ins, so the tests
 * can look at what is left behind after failures.
 */
const TENANT_ID = "tenant-1";
const DOCUMENT_ID = "11111111-1111-4111-8111-111111111111";

interface ChunkRow {
  id: string;
  documentId: string;
  content: string;
  chunkIndex: number;
  pageNumber: number | null;
}
interface DocumentRow {
  id: string;
  organizationId: string;
  mimeType: string;
  status: string;
  processingError?: string | null;
  pageCount?: number | null;
  chunkCount?: number;
  wordCount?: number;
}

const state = vi.hoisted(() => ({
  document: undefined as any,
  chunks: [] as any[],
  vectors: new Map<string, number[]>(),
}));

const mocks = vi.hoisted(() => ({
  getObjectSize: vi.fn(),
  getObjectBuffer: vi.fn(),
  createEmbeddings: vi.fn(),
  upsertChunks: vi.fn(),
  deleteDocumentVectors: vi.fn(),
}));

vi.mock("../../config/database.js", () => {
  const matches = (where: { id: string; status?: string }) =>
    state.document?.id === where.id &&
    (!where.status || state.document.status === where.status);
  return {
    db: {
      document: {
        findFirst: async ({ where }: any) =>
          matches(where) &&
          state.document.organizationId === where.organizationId
            ? { ...state.document }
            : null,
        updateMany: async ({ where, data }: any) => {
          if (!matches(where)) return { count: 0 };
          Object.assign(state.document, data);
          return { count: 1 };
        },
      },
      documentChunk: {
        findMany: async () => state.chunks.map(({ id }) => ({ id })),
        deleteMany: async () => {
          state.chunks = [];
        },
        createMany: async ({ data }: any) => {
          if (!state.document) throw new Error("Foreign key violated");
          state.chunks.push(...data);
        },
      },
      $transaction: (steps: Promise<unknown>[]) => Promise.all(steps),
    },
  };
});
vi.mock("../../services/s3.service.js", () => ({
  s3Service: {
    getObjectSize: mocks.getObjectSize,
    getObjectBuffer: mocks.getObjectBuffer,
  },
}));
vi.mock("../../services/embedding.service.js", () => ({
  embeddingService: { createEmbeddings: mocks.createEmbeddings },
}));
vi.mock("../../services/pinecone.service.js", () => ({
  pineconeService: {
    upsertChunks: mocks.upsertChunks,
    deleteDocumentVectors: mocks.deleteDocumentVectors,
  },
}));

const { processDocument, MAX_CHUNKS, MAX_CHARACTERS } =
  await import("../../workers/process-document.js");
const { chunkingService } = await import("../../services/chunking.service.js");

const require = createRequire(import.meta.url);
const samples = path.join(
  path.dirname(require.resolve("pdf-parse")),
  "test/data",
);
const PDF = readFileSync(path.join(samples, "04-valid.pdf"));
const DAMAGED_PDF = readFileSync(path.join(samples, "03-invalid.pdf"));

const document = () => state.document as DocumentRow;
const chunks = () => state.chunks as ChunkRow[];

const job = (attemptsMade = 0) =>
  ({
    data: { documentId: DOCUMENT_ID, tenantId: TENANT_ID, storageKey: "key" },
    attemptsMade,
    opts: { attempts: 3 },
  }) as Job<IngestionJob>;

function storeFile(file: Buffer) {
  mocks.getObjectSize.mockResolvedValue(file.length);
  // A new one per download, because reading a file uses it up
  mocks.getObjectBuffer.mockImplementation(async () => Buffer.from(file));
}
const storeVectors = (rows: ChunkRow[], embeddings: number[][]) =>
  rows.forEach((row, i) => state.vectors.set(row.id, embeddings[i]));

function expectFullyIndexed() {
  expect(document()).toMatchObject({
    status: "INDEXED",
    processingError: null,
    pageCount: 5,
    chunkCount: chunks().length,
  });
  expect(chunks().length).toBeGreaterThan(5);
  expect([...state.vectors.keys()].sort()).toEqual(
    chunks()
      .map((chunk) => chunk.id)
      .sort(),
  );
}

describe("processDocument", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    state.document = {
      id: DOCUMENT_ID,
      organizationId: TENANT_ID,
      mimeType: FILE_TYPES.pdf,
      status: "PROCESSING",
    };
    state.chunks = [];
    state.vectors.clear();

    storeFile(PDF);
    mocks.createEmbeddings.mockImplementation(async (texts: string[]) =>
      texts.map((_, i) => [i]),
    );
    mocks.upsertChunks.mockImplementation(
      async (_tenant, _document, rows, embeddings) =>
        storeVectors(rows, embeddings),
    );
    mocks.deleteDocumentVectors.mockImplementation(
      async (_tenant, _document, ids: string[]) =>
        ids.forEach((id) => state.vectors.delete(id)),
    );
  });

  it("indexes a PDF with the right pages", async () => {
    await processDocument(job());

    expectFullyIndexed();
    expect(document().wordCount).toBeGreaterThan(1000);
    expect(
      chunks().find((c) => c.content.includes("361-365"))?.pageNumber,
    ).toBe(1);
    expect(
      chunks().find((c) => c.content.includes("References\n1.Palmer"))
        ?.pageNumber,
    ).toBe(5);
    expect(mocks.createEmbeddings).toHaveBeenCalledWith(
      chunks().map((c) => c.content),
      "RETRIEVAL_DOCUMENT",
      expect.any(Function),
    );
    expect(mocks.upsertChunks.mock.calls[0].slice(0, 2)).toEqual([
      TENANT_ID,
      DOCUMENT_ID,
    ]);
  });

  it("reads one file at a time, also when the one before failed", async () => {
    let reading = 0;
    let mostAtOnce = 0;
    mocks.getObjectBuffer.mockImplementation(async () => {
      mostAtOnce = Math.max(mostAtOnce, ++reading);
      await new Promise((resolve) => setTimeout(resolve, 20));
      reading--;
      throw new Error("storage is away");
    });
    const results = await Promise.allSettled([
      processDocument(job()),
      processDocument(job()),
      processDocument(job()),
    ]);
    expect(results.map((r) => r.status)).toEqual(Array(3).fill("rejected"));
    expect(mocks.getObjectBuffer).toHaveBeenCalledTimes(3);
    expect(mostAtOnce).toBe(1);
  });

  it.each([
    ["DOCX", FILE_TYPES.docx, makeDocx(["First point.", "Second point."])],
    ["TXT", FILE_TYPES.txt, Buffer.from("First point.\n\nSecond point.")],
  ])("indexes a %s without inventing pages", async (_name, mimeType, file) => {
    state.document.mimeType = mimeType;
    storeFile(file);

    await processDocument(job());

    expect(document()).toMatchObject({
      status: "INDEXED",
      pageCount: null,
      wordCount: 4,
      chunkCount: 1,
    });
    expect(chunks()).toEqual([
      {
        id: `${DOCUMENT_ID}_0`,
        documentId: DOCUMENT_ID,
        chunkIndex: 0,
        content: "First point.\n\nSecond point.",
        pageNumber: null,
      },
    ]);
    expect(mocks.upsertChunks.mock.calls[0][2]).toEqual(chunks());
  });

  it("recovers on a retry after failing half way through", async () => {
    mocks.upsertChunks.mockImplementationOnce(async (_t, _d, rows, vectors) => {
      storeVectors(rows.slice(0, 3), vectors);
      throw new Error("pinecone: 503 at https://internal-host");
    });

    await expect(processDocument(job(0))).rejects.toThrow("pinecone");
    // Still being worked on, so the user sees no failure yet
    expect(document().status).toBe("PROCESSING");
    expect(document().processingError).toBeUndefined();

    await processDocument(job(1));
    expectFullyIndexed();
  });

  it("removes chunks and vectors that an older version left behind", async () => {
    state.chunks = [{ id: "old-uuid", documentId: DOCUMENT_ID }];
    state.vectors.set("old-uuid", [1]);

    await processDocument(job());

    expectFullyIndexed();
    expect(state.vectors.has("old-uuid")).toBe(false);
  });

  it("marks the document failed on the last attempt, with a safe reason", async () => {
    mocks.createEmbeddings.mockRejectedValue(
      new Error("API key AIza-secret is invalid"),
    );

    await expect(processDocument(job(1))).rejects.toThrow();
    expect(document().status).toBe("PROCESSING");

    await expect(processDocument(job(2))).rejects.toThrow();
    expect(document()).toMatchObject({
      status: "FAILED",
      processingError:
        "Processing failed because of a temporary problem. Please try again.",
    });
  });

  it("says so at once when the daily limit of Gemini is used up", async () => {
    mocks.createEmbeddings.mockRejectedValue(
      new ApiError({
        status: 429,
        message: '{"quotaId": "EmbedContentRequestsPerDayPerProject-FreeTier"}',
      }),
    );

    await expect(processDocument(job(0))).rejects.toBeInstanceOf(
      UnrecoverableError,
    );
    expect(document()).toMatchObject({
      status: "FAILED",
      processingError:
        "The AI service has reached its limit for today. Please try again tomorrow.",
    });
  });

  describe("files that can never work", () => {
    it.each([
      ["not a PDF", Buffer.from("<html>hello</html>"), "not a valid PDF"],
      ["damaged", DAMAGED_PDF, "could not be read"],
    ])("fails at once when the file is %s", async (_name, file, reason) => {
      storeFile(file);

      await expect(processDocument(job(0))).rejects.toBeInstanceOf(
        UnrecoverableError,
      );
      expect(document().status).toBe("FAILED");
      expect(document().processingError).toContain(reason);
      expect(mocks.createEmbeddings).not.toHaveBeenCalled();
    });

    it("refuses a large file without downloading it", async () => {
      mocks.getObjectSize.mockResolvedValue(50 * 1024 * 1024 + 1);

      await expect(processDocument(job(0))).rejects.toBeInstanceOf(
        UnrecoverableError,
      );
      expect(document().processingError).toContain("50 MB");
      expect(mocks.getObjectBuffer).not.toHaveBeenCalled();
    });

    it("reads a file as the stored type says, whatever it contains", async () => {
      state.document.mimeType = FILE_TYPES.docx; // but the file is a PDF

      await expect(processDocument(job(0))).rejects.toBeInstanceOf(
        UnrecoverableError,
      );
      expect(document().status).toBe("FAILED");
      expect(document().processingError).toContain("not a valid Word document");
    });

    it("explains a text file with nothing in it", async () => {
      state.document.mimeType = FILE_TYPES.txt;
      storeFile(Buffer.from(" \n\t\n"));

      await expect(processDocument(job(0))).rejects.toBeInstanceOf(
        UnrecoverableError,
      );
      expect(document().processingError).toBe(
        "No readable text was found in this file.",
      );
    });

    it("refuses far too much text without splitting it first", async () => {
      state.document.mimeType = FILE_TYPES.txt;
      storeFile(Buffer.alloc(MAX_CHARACTERS + 1, "a"));
      const split = vi.spyOn(chunkingService, "splitPages");

      await expect(processDocument(job(0))).rejects.toBeInstanceOf(
        UnrecoverableError,
      );
      expect(document().processingError).toContain("too much text");
      expect(split).not.toHaveBeenCalled();
      split.mockRestore();
    });

    it("does not even download a text file that is far too long", async () => {
      state.document.mimeType = FILE_TYPES.txt;
      mocks.getObjectSize.mockResolvedValue(3 * MAX_CHARACTERS + 1);

      await expect(processDocument(job(0))).rejects.toBeInstanceOf(
        UnrecoverableError,
      );
      expect(document().processingError).toContain("too much text");
      expect(mocks.getObjectBuffer).not.toHaveBeenCalled();
    });

    it("explains a missing file", async () => {
      mocks.getObjectSize.mockResolvedValue(null);

      await expect(processDocument(job(0))).rejects.toBeInstanceOf(
        UnrecoverableError,
      );
      expect(document().processingError).toContain("upload it again");
    });

    it("explains a PDF without text", async () => {
      vi.spyOn(chunkingService, "splitPages").mockResolvedValueOnce([]);

      await expect(processDocument(job(0))).rejects.toBeInstanceOf(
        UnrecoverableError,
      );
      expect(document().processingError).toContain("No readable text");
    });

    it("refuses a document with too many chunks before paying for it", async () => {
      vi.spyOn(chunkingService, "splitPages").mockResolvedValueOnce(
        new Array(MAX_CHUNKS + 1).fill({ content: "x", pageNumber: 1 }),
      );

      await expect(processDocument(job(0))).rejects.toBeInstanceOf(
        UnrecoverableError,
      );
      expect(document().processingError).toContain("too much text");
      expect(mocks.createEmbeddings).not.toHaveBeenCalled();
    });
  });

  describe("document deleted while it is processed", () => {
    it("stops embedding a long document that was deleted", async () => {
      let batches = 0;
      mocks.createEmbeddings.mockImplementation(
        async (texts: string[], _task, beforeBatch) => {
          for (; batches < 5; batches++) {
            await beforeBatch();
            state.document.status = "DELETED";
          }
          return texts.map(() => [1]);
        },
      );

      await processDocument(job());

      expect(batches).toBe(1);
      expect(mocks.upsertChunks).not.toHaveBeenCalled();
    });

    it("stops before writing when it was deleted during embedding", async () => {
      mocks.createEmbeddings.mockImplementation(async (texts: string[]) => {
        state.document.status = "DELETED";
        return texts.map(() => [1]);
      });

      await processDocument(job());

      expect(mocks.upsertChunks).not.toHaveBeenCalled();
      expect(document().status).toBe("DELETED");
    });

    it.each([
      ["marked as deleted", () => (state.document.status = "DELETED")],
      ["already gone", () => (state.document = undefined)],
    ])(
      "removes its vectors when it is %s after the upsert",
      async (_n, del) => {
        mocks.upsertChunks.mockImplementation(async (_t, _d, rows, vectors) => {
          storeVectors(rows, vectors);
          state.chunks = [];
          del();
        });

        await processDocument(job());

        expect(state.vectors.size).toBe(0);
        expect(state.document?.status).not.toBe("INDEXED");
      },
    );

    it("removes partial vectors when the delete made a step fail", async () => {
      mocks.upsertChunks.mockImplementation(async (_t, _d, rows, vectors) => {
        storeVectors(rows.slice(0, 2), vectors);
        state.document = undefined;
        throw new Error("connection reset");
      });

      await processDocument(job());

      expect(state.vectors.size).toBe(0);
    });

    it("cleans up on the next attempt when the worker died in between", async () => {
      state.vectors.set(`${DOCUMENT_ID}_0`, [1]);
      state.document = undefined;

      await processDocument(job());

      expect(state.vectors.size).toBe(0);
      expect(mocks.getObjectSize).not.toHaveBeenCalled();
    });
  });

  it("does not touch a document that is already indexed", async () => {
    state.document.status = "INDEXED";

    await processDocument(job());

    expect(mocks.deleteDocumentVectors).not.toHaveBeenCalled();
    expect(mocks.getObjectSize).not.toHaveBeenCalled();
  });

  it("does not touch a document of another tenant", async () => {
    state.document.organizationId = "tenant-2";

    await processDocument(job());

    expect(document().status).toBe("PROCESSING");
    expect(mocks.getObjectSize).not.toHaveBeenCalled();
  });
});
