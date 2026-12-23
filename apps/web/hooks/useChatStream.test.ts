import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { useChatStream } from "@/hooks/useChatStream";
import { NETWORK_ERROR_MESSAGE } from "@/lib/api/errors";

const fetchMock = vi.fn();
let controller: ReadableStreamDefaultController<Uint8Array>;

const push = (data: string) =>
  controller.enqueue(new TextEncoder().encode(`data: ${data}\n\n`));

/** A response whose body the test feeds by hand, and that obeys the signal. */
function openResponse(_url: string, { signal }: RequestInit) {
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      controller = c;
      signal?.addEventListener("abort", () => c.error(signal.reason));
    },
  });
  return Promise.resolve(new Response(body));
}

/** Sends a question and waits for the stream to open. */
async function ask(onAnswerStarted?: () => void) {
  const view = renderHook(() => useChatStream({ onAnswerStarted }));
  await act(async () => view.result.current.send("Why?"));
  return { ...view, answer: () => view.result.current.messages.at(-1)! };
}

beforeEach(() => {
  fetchMock.mockReset().mockImplementation(openResponse);
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

test("streams an answer to the end", async () => {
  const onAnswerStarted = vi.fn();
  const { result, answer } = await ask(onAnswerStarted);
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
    message: "Why?",
  });
  expect(result.current.isStreaming).toBe(true);
  expect(onAnswerStarted).toHaveBeenCalledOnce();

  await act(async () => {
    push('{"text":"Because "}');
    push('{"text":"so [1]"}');
    push('{"citations":[{"chunkId":"c1"}]}');
    push("[DONE]");
  });

  expect(answer()).toMatchObject({
    content: "Because so [1]",
    status: "done",
    citations: [{ chunkId: "c1" }],
  });
  expect(result.current.isStreaming).toBe(false);
});

describe("failures", () => {
  test("an error event ends the answer with its message, and can be retried", async () => {
    const { result, answer } = await ask();
    await act(async () => {
      push('{"text":"Half"}');
      push('{"error":"The AI is busy.","code":"AI_OVERLOADED"}');
    });
    expect(answer()).toMatchObject({
      content: "Half",
      status: "error",
      error: { message: "The AI is busy.", canRetry: true },
    });
    expect(result.current.isStreaming).toBe(false);

    await act(async () => result.current.retry());
    await act(async () => {
      push('{"text":"Whole"}');
      push("[DONE]");
    });
    expect(result.current.messages).toHaveLength(2);
    expect(answer()).toMatchObject({ content: "Whole", status: "done" });
    expect(answer().error).toBeUndefined();
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({
      message: "Why?",
    });
  });

  test("a stream that ends without [DONE] is interrupted", async () => {
    const { answer } = await ask();
    await act(async () => {
      push('{"text":"Half"}');
      controller.close();
    });
    expect(answer()).toMatchObject({ content: "Half", status: "interrupted" });
  });

  test("a connection that drops mid-answer is interrupted", async () => {
    const { answer } = await ask();
    await act(async () => {
      push('{"text":"Half"}');
    });
    await act(async () => controller.error(new TypeError("network error")));
    expect(answer()).toMatchObject({ content: "Half", status: "interrupted" });
  });

  test("an answer without any text is an error, not endless typing", async () => {
    const { answer } = await ask();
    await act(async () => push("[DONE]"));
    expect(answer().status).toBe("error");
  });

  test("reaching the monthly limit offers no retry", async () => {
    fetchMock.mockResolvedValue(
      Response.json({ error: "Limit reached", code: "QUERY_LIMIT" }, { status: 429 }),
    );
    const { answer } = await ask();
    expect(answer().error).toEqual({
      message: "Limit reached",
      canRetry: false,
    });
  });

  test("an error page that is not JSON gets a readable message", async () => {
    fetchMock.mockResolvedValue(
      new Response("<html>Bad gateway</html>", { status: 502 }),
    );
    const { answer } = await ask();
    expect(answer().error?.message).toBe(
      "Failed to get a response. Please try again.",
    );
  });

  test("an unreachable server says so", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    const { answer } = await ask();
    expect(answer().error?.message).toBe(NETWORK_ERROR_MESSAGE);
  });
});

describe("stopping", () => {
  test("stop keeps the text so far and frees the composer", async () => {
    const { result, answer } = await ask();
    await act(async () => push('{"text":"Half"}'));
    await act(async () => result.current.stop());
    expect(answer()).toMatchObject({ content: "Half", status: "stopped" });
    expect(result.current.isStreaming).toBe(false);
  });

  test("unmounting aborts the request", async () => {
    const { unmount } = await ask();
    const { signal } = fetchMock.mock.calls[0][1];
    unmount();
    expect(signal.aborted).toBe(true);
  });

  test("a second question waits for the first answer", async () => {
    const { result } = await ask();
    await act(async () => result.current.send("Another"));
    expect(fetchMock).toHaveBeenCalledOnce();
    await waitFor(() => expect(result.current.messages).toHaveLength(2));
  });
});
