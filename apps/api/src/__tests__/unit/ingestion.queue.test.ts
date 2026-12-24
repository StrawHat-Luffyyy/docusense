import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const mockAdd = vi.fn();
const mockGetJobs = vi.fn();
const mockQueue = vi.fn();
vi.mock("bullmq", () => ({
  Queue: class {
    add = mockAdd;
    getJobs = mockGetJobs;
    on() {}
    constructor(...args: unknown[]) {
      mockQueue(...args);
    }
  },
}));
vi.mock("../../config/redis.js", () => ({
  getRedisConnectionOptions: () => ({ host: "localhost" }),
}));

const { enqueueDocumentProcessing, findQueuedDocumentIds } =
  await import("../../queues/ingestion.queue.js");

const payload = { documentId: "d", tenantId: "t", storageKey: "k" };

describe("enqueueDocumentProcessing", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockAdd.mockReset();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("adds the job and leaves no timer behind", async () => {
    mockAdd.mockResolvedValue({});

    await enqueueDocumentProcessing(payload);

    expect(mockAdd).toHaveBeenCalledWith("process-document", payload);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("throws instead of hanging when Redis cannot be reached", async () => {
    mockAdd.mockReturnValue(new Promise(() => {}));

    const expectation = expect(
      enqueueDocumentProcessing(payload),
    ).rejects.toThrow("Timed out");
    await vi.advanceTimersByTimeAsync(5_000);
    await expectation;
  });

  it("does not queue commands while Redis is offline", () => {
    expect(mockQueue.mock.calls[0][1].connection).toMatchObject({
      enableOfflineQueue: false,
    });
  });
});

describe("findQueuedDocumentIds", () => {
  it("survives a job that is gone when it is read", async () => {
    mockGetJobs.mockResolvedValue([{ data: payload }, undefined]);
    expect(await findQueuedDocumentIds()).toEqual(new Set(["d"]));
  });
});
