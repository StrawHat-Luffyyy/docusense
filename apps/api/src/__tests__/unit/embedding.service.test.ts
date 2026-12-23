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

  it("sends at most 100 texts per request and keeps the order", async () => {
    answerWithVectors();
    const texts = Array.from({ length: 250 }, (_, i) => `text ${i}`);

    const vectors = await embeddingService.createEmbeddings(
      texts,
      "RETRIEVAL_DOCUMENT",
    );

    expect(vectors).toHaveLength(250);
    const sent = mockFetch.mock.calls.map((_, i) => sentRequests(i));
    expect(sent.map((requests) => requests.length)).toEqual([100, 100, 50]);
    expect(sent.flat().map((r) => r.content.parts[0].text)).toEqual(texts);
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

  it("gives up after a limited number of tries", async () => {
    mockFetch.mockImplementation(async () => errorResponse(429));

    const result = embeddingService.createEmbeddings(
      ["Hello"],
      "RETRIEVAL_DOCUMENT",
    );
    const expectation = expect(result).rejects.toMatchObject({ status: 429 });
    await vi.runAllTimersAsync();

    await expectation;
    expect(mockFetch).toHaveBeenCalledTimes(5);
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
