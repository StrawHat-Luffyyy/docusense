import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const mocks = vi.hoisted(() => ({
  close: vi.fn(),
  disconnect: vi.fn(),
  processDocument: vi.fn(),
  markFailed: vi.fn(),
  workerArgs: [] as any[],
  handlers: new Map<string, (...args: any[]) => unknown>(),
}));
vi.mock("bullmq", () => ({
  Worker: class {
    close = mocks.close;
    constructor(...args: unknown[]) {
      mocks.workerArgs = args;
    }
    on(event: string, handler: () => unknown) {
      mocks.handlers.set(event, handler);
    }
  },
}));
vi.mock("../../config/database.js", () => ({
  db: { $disconnect: mocks.disconnect },
}));
vi.mock("../../config/redis.js", () => ({
  getRedisConnectionOptions: () => ({}),
}));
vi.mock("../../queues/ingestion.queue.js", () => ({
  INGESTION_QUEUE_NAME: "document-ingestion",
}));
vi.mock("../../workers/process-document.js", () => ({
  processDocument: mocks.processDocument,
  markFailed: mocks.markFailed,
}));

const signals = ["SIGTERM", "SIGINT"] as const;
const before = signals.map((signal) => process.listeners(signal));

describe("ingestion worker", () => {
  beforeEach(async () => {
    vi.resetModules();
    vi.clearAllMocks();
    await import("../../workers/ingestion.worker.js");
  });
  afterEach(() => {
    signals.forEach((signal, i) => {
      for (const listener of process.listeners(signal)) {
        if (!before[i].includes(listener)) process.off(signal, listener);
      }
    });
    vi.restoreAllMocks();
  });

  it("runs processDocument with a fixed concurrency", () => {
    expect(mocks.workerArgs[0]).toBe("document-ingestion");
    expect(mocks.workerArgs[1]).toBe(mocks.processDocument);
    expect(mocks.workerArgs[2]).toMatchObject({ concurrency: 2 });
  });

  it("finishes running jobs before it exits, once", async () => {
    const exit = vi.spyOn(process, "exit").mockReturnValue(undefined as never);
    let finishJobs = () => {};
    mocks.close.mockReturnValue(
      new Promise<void>((resolve) => (finishJobs = resolve)),
    );

    process.emit("SIGTERM");
    process.emit("SIGINT");
    await Promise.resolve();
    expect(mocks.disconnect).not.toHaveBeenCalled();
    expect(exit).not.toHaveBeenCalled();

    finishJobs();
    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(0));
    expect(mocks.close).toHaveBeenCalledTimes(1);
    expect(mocks.disconnect).toHaveBeenCalledTimes(1);
  });

  it("marks a document failed when BullMQ gave up on a crashed job", async () => {
    const failed = mocks.handlers.get("failed")!;
    const data = { documentId: "doc-1" };

    await failed({ data });
    expect(mocks.markFailed).not.toHaveBeenCalled();

    await failed({ data, deferredFailure: "job stalled too often" });
    expect(mocks.markFailed).toHaveBeenCalledWith("doc-1");
  });
});
