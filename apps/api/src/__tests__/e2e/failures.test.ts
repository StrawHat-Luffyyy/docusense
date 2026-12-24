import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "crypto";
import { FILE_TYPES } from "../../services/extract.types.js";
import { makeDocx } from "../helpers/docx.js";
import { makePdf } from "../helpers/textPdf.js";
import { settingsFromEnv, startStack, until, type Stack } from "./stack.js";

const settings = settingsFromEnv();
const TEXT = Buffer.from("Every employee gets 27 vacation days per year.");

describe.skipIf(!settings)("when processing goes wrong", () => {
  let stack: Stack;
  beforeAll(async () => {
    stack = await startStack(settings!);
    // The files share one database, so each waits for the ones before it
  }, 600_000);
  afterAll(() => stack?.stop());
  afterEach(() => {
    stack.fakes.clearFaults();
    stack.fakes.embedLimit = undefined;
  });

  const newAdmin = () =>
    stack.as({
      userId: "user_admin",
      orgId: `org_${randomUUID()}`,
      orgRole: "org:admin",
    });
  /** What is stored for one document, looked up behind the API's back */
  const stored = async (id: string) => {
    const { rows } = await stack.sql.query(
      `SELECT status, "chunkCount" AS counted, "organizationId" AS tenant,
              (SELECT count(*)::int FROM "DocumentChunk" WHERE "documentId" = $1) AS chunks
       FROM "Document" WHERE id = $1`,
      [id],
    );
    const vectors = [...stack.fakes.namespaces.values()]
      .flatMap((all) => [...all.values()])
      .filter((v) => v.metadata?.documentId === id).length;
    const files = (await stack.s3.list()).filter((key) => key.includes(id));
    return { row: rows[0], vectors, files: files.length };
  };
  /** The API and the worker reconnect on their own, within 20 seconds */
  const waitForQueue = async () => {
    const admin = newAdmin();
    const id = await admin.upload("a.txt", FILE_TYPES.txt, TEXT);
    await until(async () => (await admin.process(id)).status === 202, 40_000);
    await admin.waitForStatus(id, "INDEXED");
  };
  const calls = (operation: string) =>
    stack.fakes.calls.filter((c) => c.operation === operation).length;

  it("tries again by itself after a temporary error", async () => {
    const admin = newAdmin();
    stack.fakes.setFault("embed", { status: 400, times: 1 });
    const id = await admin.index("a.txt", FILE_TYPES.txt, TEXT);
    expect(await stored(id)).toMatchObject({
      row: { counted: 1, chunks: 1 },
      vectors: 1,
    });
  }, 30_000);

  it("waits for Gemini's limit with a long document, while questions work", async () => {
    const admin = newAdmin();
    await admin.index("a.txt", FILE_TYPES.txt, TEXT);
    const pages = Array.from({ length: 250 }, (_, i) =>
      i === 240
        ? "The lighthouse keeper was called Ottoline Marsh."
        : `Page ${i + 1} is about harbour number ${i + 1}.`,
    );
    stack.fakes.embedLimit = { texts: 100, windowMs: 6_000 };
    const before = calls("embed");
    const id = await admin.upload("long.pdf", FILE_TYPES.pdf, makePdf(pages));
    await admin.process(id);
    // The first batch is through and the second one was refused
    await until(async () => calls("embed") >= before + 2, 20_000);
    const answer = await admin.ask("How many vacation days do I get?");
    expect(answer.text).toContain("27");
    expect((await stored(id)).row.status).toBe("PROCESSING");

    await admin.waitForStatus(id, "INDEXED");
    expect(await stored(id)).toMatchObject({
      row: { counted: 250, chunks: 250 },
      vectors: 250,
    });
    const found = await admin.ask("Who was the lighthouse keeper?");
    expect(found.text).toContain("Ottoline Marsh");
    expect(found.citations![0]).toMatchObject({ documentId: id });

    // It went on where it had stopped, instead of starting again
    const firstTexts = stack.fakes.calls
      .filter((c) => c.operation === "embed")
      .map((c) => c.body.requests[0].content.parts[0].text);
    expect(firstTexts.filter((t) => t.startsWith("Page 1 is"))).toHaveLength(1);
  }, 90_000);

  it("fails after three attempts, and the retry button works", async () => {
    const admin = newAdmin();
    stack.fakes.setFault("embed", { status: 400 });
    const before = calls("embed");
    const id = await admin.upload("a.txt", FILE_TYPES.txt, TEXT);
    await admin.process(id);
    const failed = await admin.waitForStatus(id, "FAILED");
    expect(failed.processingError).toBe(
      "Processing failed because of a temporary problem. Please try again.",
    );
    expect(calls("embed") - before).toBe(3);

    stack.fakes.clearFaults();
    expect((await admin.process(id)).status).toBe(202);
    const indexed = await admin.waitForStatus(id, "INDEXED");
    expect(indexed.processingError).toBeNull();
    expect(await stored(id)).toMatchObject({
      row: { chunks: 1 },
      vectors: 1,
      files: 1,
    });
  }, 60_000);

  it("leaves no double chunks when storing vectors failed half way", async () => {
    const admin = newAdmin();
    // 150 chunks are two upserts: the second one fails once
    const file = Buffer.from(
      Array.from({ length: 150 }, (_, i) => `${i} `.repeat(250)).join("\n\n"),
    );
    const id = await admin.upload("a.txt", FILE_TYPES.txt, file);
    stack.fakes.setFault("pinecone.upsert", { delayMs: 300, times: 1 });
    const before = calls("pinecone.upsert");
    await admin.process(id);
    await until(() => calls("pinecone.upsert") > before);
    stack.fakes.setFault("pinecone.upsert", { status: 400, times: 1 });
    await admin.waitForStatus(id, "INDEXED");
    const { row, vectors } = await stored(id);
    expect(row.chunks).toBeGreaterThan(100);
    expect(row).toMatchObject({ chunks: row.counted });
    expect(vectors).toBe(row.counted);
  }, 40_000);

  it.each([
    ["text named .pdf", FILE_TYPES.pdf, TEXT, "not a valid PDF"],
    [
      "damaged PDF",
      FILE_TYPES.pdf,
      makePdf(["Hello"]).subarray(0, 200),
      "could not be read",
    ],
    ["PDF without text", FILE_TYPES.pdf, makePdf(["", ""]), "Scanned PDFs"],
    ["text named .docx", FILE_TYPES.docx, TEXT, "not a valid Word document"],
    ["empty Word file", FILE_TYPES.docx, makeDocx([" "]), "No readable text"],
    [
      "old .doc",
      FILE_TYPES.docx,
      Buffer.from("d0cf11e0a1b11ae1aaaa", "hex"),
      "old .doc format",
    ],
    [
      "binary named .txt",
      FILE_TYPES.txt,
      Buffer.from([1, 0, 2, 0xff, 0xfe]),
      "not plain text",
    ],
  ])(
    "says what is wrong with: %s",
    async (_name, type, file, message) => {
      const admin = newAdmin();
      const id = await admin.upload("file", type, file);
      await admin.process(id);
      const failed = await admin.waitForStatus(id, "FAILED", 20_000);
      expect(failed.processingError).toContain(message);
      expect(await stored(id)).toMatchObject({
        row: { chunks: 0 },
        vectors: 0,
      });
    },
    30_000,
  );

  it("starts one job for several /process calls at once", async () => {
    const admin = newAdmin();
    const id = await admin.upload("a.txt", FILE_TYPES.txt, TEXT);
    const before = calls("embed");
    const answers = await Promise.all(
      Array.from({ length: 8 }, () => admin.process(id)),
    );
    const statuses = answers.map((a) => a.status).sort();
    expect(statuses[0]).toBe(202);
    // The others come too late, or no longer find the upload
    expect(statuses.slice(1).every((s) => s === 409 || s === 400)).toBe(true);
    await admin.waitForStatus(id, "INDEXED");
    expect(calls("embed") - before).toBe(1);
    expect(await stored(id)).toMatchObject({
      row: { chunks: 1 },
      vectors: 1,
      files: 1,
    });
  }, 30_000);

  it.each(["embed", "pinecone.upsert"] as const)(
    "removes everything of a document deleted during %s",
    async (operation) => {
      const admin = newAdmin();
      const id = await admin.upload("a.txt", FILE_TYPES.txt, TEXT);
      stack.fakes.setFault(operation, { delayMs: 1500, times: 1 });
      const before = calls(operation);
      await admin.process(id);
      await until(() => calls(operation) > before);
      const removed = await admin.call("DELETE", `/api/documents/${id}`);
      expect(removed.status).toBe(200);
      await stack.worker.program.waitFor(
        `"documentId":"${id}","msg":"Document was deleted, processing stopped"`,
      );
      expect(await stored(id)).toEqual({
        row: undefined,
        vectors: 0,
        files: 0,
      });
    },
    30_000,
  );

  it("does not lose a file when the clean-up of old uploads races with /process", async () => {
    const admin = newAdmin();
    const ids = await Promise.all(
      Array.from({ length: 12 }, () =>
        admin.upload("a.txt", FILE_TYPES.txt, TEXT),
      ),
    );
    await stack.sql.query(
      `UPDATE "Document" SET "createdAt" = now() - interval '2 days' WHERE id = ANY($1)`,
      [ids],
    );
    // Listing documents runs the clean-up
    const [results] = await Promise.all([
      Promise.all(ids.map((id) => admin.process(id))),
      ...Array.from({ length: 6 }, () => admin.call("GET", "/api/documents")),
    ]);
    const started = ids.filter((_, i) => results[i].status === 202);
    for (const [i, id] of ids.entries()) {
      if (started.includes(id)) {
        await admin.waitForStatus(id, "INDEXED");
        expect(await stored(id)).toMatchObject({ vectors: 1, files: 1 });
      } else {
        expect([400, 404, 409]).toContain(results[i].status);
        expect(await stored(id)).toEqual({
          row: undefined,
          vectors: 0,
          files: 0,
        });
      }
    }
    const usage = await admin.call("GET", "/api/usage");
    expect(usage.body.usage.documentCount).toBe(started.length);
  }, 60_000);

  it("answers while Redis is away, and processes again when it is back", async () => {
    const admin = newAdmin();
    const id = await admin.upload("a.txt", FILE_TYPES.txt, TEXT);
    await stack.proxies.redis.down();
    try {
      const start = Date.now();
      const refused = await admin.process(id);
      expect(refused.status).toBe(503);
      expect(Date.now() - start).toBeLessThan(8_000);
      expect(await admin.document(id)).toMatchObject({
        status: "FAILED",
        processingError: "Processing could not be started. Please retry.",
      });
      const health = await fetch(`${stack.apiUrl}/api/health`, {
        signal: AbortSignal.timeout(8_000),
      });
      expect(health.status).toBe(503);
    } finally {
      await stack.proxies.redis.up();
    }
    await waitForQueue();
    expect((await admin.process(id)).status).toBe(202);
    await admin.waitForStatus(id, "INDEXED");
    expect(await stored(id)).toMatchObject({ vectors: 1, files: 1 });
  }, 90_000);

  it("finishes a job when Redis went away in the middle of it", async () => {
    const admin = newAdmin();
    const id = await admin.upload("a.txt", FILE_TYPES.txt, TEXT);
    stack.fakes.setFault("embed", { delayMs: 3000, times: 1 });
    const before = calls("embed");
    await admin.process(id);
    await until(() => calls("embed") > before);
    await stack.proxies.redis.down();
    await admin.waitForStatus(id, "INDEXED");
    await stack.proxies.redis.up();
    await waitForQueue();
  }, 90_000);

  it("tries again when the database went away in the middle of a job", async () => {
    const admin = newAdmin();
    const id = await admin.upload("a.txt", FILE_TYPES.txt, TEXT);
    stack.fakes.setFault("embed", { delayMs: 1000, times: 1 });
    const before = calls("embed");
    await admin.process(id);
    await until(() => calls("embed") > before);
    await stack.proxies.postgres.down();
    await new Promise((resolve) => setTimeout(resolve, 2000));
    await stack.proxies.postgres.up();
    await admin.waitForStatus(id, "INDEXED", 40_000);
    expect(await stored(id)).toMatchObject({
      row: { chunks: 1 },
      vectors: 1,
    });
  }, 60_000);

  it("offers a retry for documents whose job was lost, and only for them", async () => {
    const admin = newAdmin();
    await stack.worker.program.kill();
    // Its job disappears with the data of Redis
    const lost = await admin.upload("a.txt", FILE_TYPES.txt, TEXT);
    await admin.process(lost);
    await stack.redis.flushdb();
    // The API stopped after claiming it: the file is still where it arrived
    const unmoved = await admin.upload("b.txt", FILE_TYPES.txt, TEXT);
    await stack.sql.query(
      `UPDATE "Document" SET status = 'PROCESSING', "storageKey" = replace("storageKey", 'uploads/', '') WHERE id = $1`,
      [unmoved],
    );
    // Only waits for a worker
    const waiting = await admin.upload("c.txt", FILE_TYPES.txt, TEXT);
    await admin.process(waiting);
    await stack.sql.query(
      `UPDATE "Document" SET "updatedAt" = now() - interval '11 minutes' WHERE id = ANY($1)`,
      [[lost, unmoved, waiting]],
    );

    await admin.waitForStatus(lost, "FAILED", 10_000);
    await admin.waitForStatus(unmoved, "FAILED", 10_000);
    expect((await admin.document(waiting)).status).toBe("PROCESSING");
    await stack.worker.start();
    await admin.waitForStatus(waiting, "INDEXED");
    for (const id of [lost, unmoved]) {
      expect((await admin.process(id)).status).toBe(202);
      await admin.waitForStatus(id, "INDEXED");
      expect(await stored(id)).toMatchObject({ vectors: 1, files: 1 });
    }
  }, 90_000);

  it("never starts more documents than the monthly limit, also in parallel", async () => {
    const admin = newAdmin();
    const ids = await Promise.all(
      Array.from({ length: 8 }, (_, i) =>
        admin.upload(`${i}.txt`, FILE_TYPES.txt, TEXT),
      ),
    );
    await stack.sql.query(
      `UPDATE "TenantUsage" SET "processedCount" = 47
       WHERE "tenantId" = (SELECT "organizationId" FROM "Document" WHERE id = $1)`,
      [ids[0]],
    );
    const statuses = await Promise.all(
      ids.map(async (id) => (await admin.process(id)).status),
    );
    expect(statuses.filter((status) => status === 202)).toHaveLength(3);
    expect(statuses.filter((status) => status === 429)).toHaveLength(5);

    const refused = ids[statuses.indexOf(429)];
    expect(await admin.document(refused)).toMatchObject({
      status: "FAILED",
      processingError: expect.stringContaining("all 50 documents"),
    });
    const { body } = await admin.call("GET", "/api/usage");
    expect(body.usage.processedCount).toBe(50);
  }, 60_000);

  it("another worker takes over the job of one that was killed", async () => {
    const admin = newAdmin();
    const id = await admin.upload("a.txt", FILE_TYPES.txt, TEXT);
    stack.fakes.setFault("embed", { hang: true, times: 1 });
    const before = calls("embed");
    await admin.process(id);
    await until(() => calls("embed") > before);
    await stack.worker.program.kill();
    expect((await admin.document(id)).status).toBe("PROCESSING");

    // The lock of a dead worker runs out after 2 minutes: do not wait for that
    const locks = await stack.redis.keys("bull:document-ingestion:*:lock");
    expect(locks).toHaveLength(1);
    await stack.redis.del(locks);
    await stack.worker.start();
    await admin.waitForStatus(id, "INDEXED", 90_000);
    expect(await stored(id)).toMatchObject({ row: { chunks: 1 }, vectors: 1 });
  }, 120_000);
});
