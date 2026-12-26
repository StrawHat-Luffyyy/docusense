import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { useChatStream } from "@/hooks/useChatStream";
import { NETWORK_ERROR_MESSAGE } from "@/lib/api/errors";
import type { SavedConversation } from "@/lib/types";

const fetchMock = vi.fn();
const SCOPE = ["d1"];
let controller: ReadableStreamDefaultController<Uint8Array>;

const push = (data: string) =>
  controller.enqueue(new TextEncoder().encode(`data: ${data}\n\n`));

const sentBody = (call: number) =>
  JSON.parse(fetchMock.mock.calls[call][1].body);

/** Completes the open answer. */
const finish = (conversationId: string) =>
  act(async () => {
    push(JSON.stringify({ conversationId }));
    push('{"text":"Because"}');
    push("[DONE]");
  });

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
  expect(sentBody(0)).toEqual({ message: "Why?", documentIds: [] });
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

describe("conversations", () => {
  test("a follow-up is sent with the id from the first answer", async () => {
    const onConversationId = vi.fn();
    const onAnswerEnded = vi.fn();
    const { result } = renderHook(() =>
      useChatStream({
        onConversationId,
        onAnswerEnded,
        documentIds: SCOPE,
      }),
    );
    await act(async () => result.current.send("Why?"));
    await finish("c1");
    expect(onConversationId).toHaveBeenCalledExactlyOnceWith("c1");
    expect(onAnswerEnded).toHaveBeenCalledExactlyOnceWith("done");

    await act(async () => result.current.send("And then?"));
    expect(sentBody(1)).toEqual({
      message: "And then?",
      conversationId: "c1",
      documentIds: ["d1"],
    });
  });

  test("a saved chat starts with its messages and continues", async () => {
    const at = new Date().toISOString();
    const conversation: SavedConversation = {
      id: "c9",
      title: "Old",
      documentIds: [],
      createdAt: at,
      updatedAt: at,
      messages: [
        {
          id: "m1",
          role: "USER",
          content: "Q",
          citations: null,
          createdAt: at,
        },
        {
          id: "m2",
          role: "ASSISTANT",
          content: "A",
          citations: [],
          createdAt: at,
        },
      ],
    };
    const { result } = renderHook(() => useChatStream({ conversation }));
    expect(result.current.messages).toMatchObject([
      { role: "user", content: "Q", status: "done" },
      { role: "assistant", content: "A", status: "done" },
    ]);
    await act(async () => result.current.send("More?"));
    expect(sentBody(0).conversationId).toBe("c9");
  });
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
    // The server saved the first half, so both answers stay
    expect(result.current.messages.map((m) => m.content)).toEqual([
      "Why?",
      "Half",
      "Why?",
      "Whole",
    ]);
    expect(answer()).toMatchObject({ content: "Whole", status: "done" });
    expect(answer().error).toBeUndefined();
    expect(sentBody(1).message).toBe("Why?");
  });

  test("an answer that starts over replaces the text so far", async () => {
    const { answer } = await ask();
    await act(async () => push('{"text":"Half of the first"}'));
    await act(async () => push('{"restart":true}'));
    expect(answer()).toMatchObject({ content: "", status: "streaming" });
    await act(async () => {
      push('{"text":"Whole"}');
      push("[DONE]");
    });
    expect(answer()).toMatchObject({ content: "Whole", status: "done" });
  });

  test("retrying an answer without text replaces it", async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({ error: "Busy", code: "AI_OVERLOADED" }, { status: 503 }),
    );
    const { result, answer } = await ask();
    expect(answer().status).toBe("error");
    await act(async () => result.current.retry());
    await act(async () => {
      push('{"text":"Whole"}');
      push("[DONE]");
    });
    expect(result.current.messages).toHaveLength(2);
    expect(answer()).toMatchObject({ content: "Whole", status: "done" });
  });

  test("a chat that is gone on the server continues in a new one", async () => {
    const { result, answer } = await ask();
    await finish("c1");
    fetchMock.mockResolvedValueOnce(
      Response.json({ error: "Not found", code: "NOT_FOUND" }, { status: 404 }),
    );
    await act(async () => result.current.send("More?"));
    expect(answer().error).toEqual({
      message: expect.stringContaining("no longer saved"),
      canRetry: true,
    });

    await act(async () => result.current.retry());
    expect(sentBody(2)).toEqual({ message: "More?", documentIds: [] });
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

  test.each(["QUERY_LIMIT", "USER_QUERY_LIMIT"])(
    "reaching the monthly limit offers no retry (%s)",
    async (code) => {
      fetchMock.mockResolvedValue(
        Response.json({ error: "Limit reached", code }, { status: 429 }),
      );
      const { answer } = await ask();
      expect(answer().error).toEqual({
        message: "Limit reached",
        canRetry: false,
      });
    },
  );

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
