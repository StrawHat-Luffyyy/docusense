import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Uses the real Google SDK and only replaces the network, so these tests also
// cover the request that is really sent and the SDK's retries.
const mockFetch = vi.fn<typeof fetch>();
vi.stubGlobal("fetch", mockFetch);

const { embeddingService } =
  await import("../../services/embedding.service.js");
const { aiConfig } = await import("../../config/ai.js");

const SIZE = aiConfig.embeddingDimensions;

/** Answers with one vector per requested text: [3, 4, 0, ...], length 5 */
function answerWithVectors(size = SIZE) {
  mockFetch.mockImplementation(async (_url, init) => {
    const { requests } = JSON.parse(String(init?.body));
    const values = new Array(size).fill(0);
    values[0] = 3;
    values[1] = 4;
    return Response.json({ embeddings: requests.map(() => ({ values })) });
  });
}
const sentRequests = (call: number) =>
  JSON.parse(String(mockFetch.mock.calls[call][1]?.body)).requests;

const errorResponse = (code: number) =>
  Response.json({ error: { code, message: "try later" } }, { status: code });

/** What Gemini really answered on 2026-12-24, with the help links left out */
const quotaResponse = (
  retryDelay = "21s",
  quotaId = "EmbedContentRequestsPerMinutePerUserPerProjectPerModel-FreeTier",
) =>
  Response.json(
    {
      error: {
        code: 429,
        message: `You exceeded your current quota.\nPlease retry in ${retryDelay}.`,
        status: "RESOURCE_EXHAUSTED",
        details: [
          {
            "@type": "type.googleapis.com/google.rpc.QuotaFailure",
            violations: [{ quotaId, quotaValue: "100" }],
          },
          { "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay },
        ],
      },
    },
    { status: 429 },
  );
const manyTexts = Array.from({ length: 250 }, (_, i) => `text ${i}`);

describe("embeddingService.createEmbeddings", () => {
  beforeEach(() => {
    mockFetch.mockReset();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("asks the configured model for the configured size and task", async () => {
    answerWithVectors();

    await embeddingService.createEmbeddings(["Hello"], "RETRIEVAL_QUERY");

    expect(String(mockFetch.mock.calls[0][0])).toContain(
      `/v1beta/models/${aiConfig.embeddingModel}:batchEmbedContents`,
    );
    expect(sentRequests(0)).toEqual([
      expect.objectContaining({
        content: expect.objectContaining({ parts: [{ text: "Hello" }] }),
        taskType: "RETRIEVAL_QUERY",
        outputDimensionality: SIZE,
      }),
    ]);
  });

  it("normalizes vectors to length 1", async () => {
    answerWithVectors();

    const [vector] = await embeddingService.createEmbeddings(
      ["Hello"],
      "RETRIEVAL_DOCUMENT",
    );

    expect(vector).toHaveLength(SIZE);
    expect(vector.slice(0, 2)).toEqual([0.6, 0.8]);
    expect(Math.hypot(...vector)).toBeCloseTo(1);
  });

  it("leaves room for questions in each batch and keeps the order", async () => {
    answerWithVectors();

    const vectors = await embeddingService.createEmbeddings(
      manyTexts,
      "RETRIEVAL_DOCUMENT",
    );

    expect(vectors).toHaveLength(250);
    const sent = mockFetch.mock.calls.map((_, i) => sentRequests(i));
    expect(sent.map((requests) => requests.length)).toEqual([90, 90, 70]);
    expect(sent.flat().map((r) => r.content.parts[0].text)).toEqual(manyTexts);
  });

  it.each([429, 503])("tries again after a %i", async (status) => {
    answerWithVectors();
    mockFetch.mockResolvedValueOnce(errorResponse(status));

    const result = embeddingService.createEmbeddings(
      ["Hello"],
      "RETRIEVAL_DOCUMENT",
    );
    await vi.runAllTimersAsync();

    expect(await result).toHaveLength(1);
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it("waits as long as Gemini says, then goes on with the same batch", async () => {
    answerWithVectors();
    const ok = mockFetch.getMockImplementation()!;
    mockFetch
      .mockImplementationOnce(ok)
      .mockImplementationOnce(async () => quotaResponse("21s"))
      .mockImplementationOnce(async () => quotaResponse("5.5s"));

    const result = embeddingService.createEmbeddings(
      manyTexts,
      "RETRIEVAL_DOCUMENT",
    );
    await vi.advanceTimersByTimeAsync(21_000);
    expect(mockFetch).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(mockFetch).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(6_500);

    expect(await result).toHaveLength(250);
    const firstTexts = mockFetch.mock.calls.map(
      (_, i) => sentRequests(i)[0].content.parts[0].text,
    );
    expect(firstTexts).toEqual([
      "text 0",
      "text 90",
      "text 90",
      "text 90",
      "text 180",
    ]);
  });

  it("does not wait when the limit of the day is used up", async () => {
    mockFetch.mockImplementation(async () =>
      quotaResponse("40s", "EmbedContentRequestsPerDayPerProject-FreeTier"),
    );

    await expect(
      embeddingService.createEmbeddings(["Hello"], "RETRIEVAL_DOCUMENT"),
    ).rejects.toMatchObject({ status: 429 });
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["a question within seconds", "RETRIEVAL_QUERY", 5, 40_000],
    [
      "a document when no batch gets through",
      "RETRIEVAL_DOCUMENT",
      10,
      9 * 22_000,
    ],
  ] as const)("gives up on %s", async (_name, task, tries, withinMs) => {
    mockFetch.mockImplementation(async () => quotaResponse());

    const result = embeddingService.createEmbeddings(["Hello"], task);
    const expectation = expect(result).rejects.toMatchObject({ status: 429 });
    await vi.advanceTimersByTimeAsync(withinMs);

    await expectation;
    expect(mockFetch).toHaveBeenCalledTimes(tries);
  });

  it("can be stopped between two batches", async () => {
    answerWithVectors();
    const beforeBatch = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("stop"));

    await expect(
      embeddingService.createEmbeddings(
        manyTexts,
        "RETRIEVAL_DOCUMENT",
        beforeBatch,
      ),
    ).rejects.toThrow("stop");
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it("does not repeat a request the API rejects", async () => {
    mockFetch.mockImplementation(async () => errorResponse(400));

    await expect(
      embeddingService.createEmbeddings(["Hello"], "RETRIEVAL_DOCUMENT"),
    ).rejects.toMatchObject({ status: 400 });
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it("explains a vector of the wrong size", async () => {
    answerWithVectors(3072);

    await expect(
      embeddingService.createEmbeddings(["Hello"], "RETRIEVAL_DOCUMENT"),
    ).rejects.toThrow(`returned 3072 dimensions but EMBEDDING_DIMENSIONS is`);
  });

  it("refuses an answer with missing vectors", async () => {
    mockFetch.mockImplementation(async () =>
      Response.json({ embeddings: [{ values: new Array(SIZE).fill(1) }] }),
    );

    await expect(
      embeddingService.createEmbeddings(["a", "b"], "RETRIEVAL_DOCUMENT"),
    ).rejects.toThrow("returned 1 vectors for 2 texts");
  });
});
