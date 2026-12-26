import { describe, expect, test } from "vitest";
import { parseChatEvent, readChatEvents, splitSseEvents } from "@/lib/chat/sse";

/** A body that delivers exactly these byte chunks. */
function streamOf(...chunks: Uint8Array[]): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      chunks.forEach((chunk) => controller.enqueue(chunk));
      controller.close();
    },
  });
}

async function readAll(body: ReadableStream<Uint8Array>) {
  const events = [];
  for await (const event of readChatEvents(body)) events.push(event);
  return events;
}

const encode = (text: string) => new TextEncoder().encode(text);

describe("splitSseEvents", () => {
  test("keeps an unfinished event for the next chunk", () => {
    expect(splitSseEvents('data: {"a":1}\n\ndata: {"b"')).toEqual({
      data: ['{"a":1}'],
      rest: 'data: {"b"',
    });
  });

  test("accepts CRLF, a missing space, comments and other fields", () => {
    const { data } = splitSseEvents(
      ": ping\r\n\r\nevent: x\r\ndata:one\r\n\r\ndata: two\r\n\r\n",
    );
    expect(data).toEqual(["one", "two"]);
  });

  test("joins several data lines of one event", () => {
    expect(splitSseEvents("data: a\ndata: b\n\n").data).toEqual(["a\nb"]);
  });
});

describe("parseChatEvent", () => {
  test.each([
    ['{"conversationId":"c1"}', { type: "conversation", id: "c1" }],
    ['{"text":"Hi"}', { type: "text", text: "Hi" }],
    ['{"restart":true}', { type: "restart" }],
    ['{"citations":[]}', { type: "citations", citations: [] }],
    ['{"metadata":{"a":1}}', { type: "metadata", metadata: { a: 1 } }],
    [
      '{"error":"Busy","code":"AI_OVERLOADED"}',
      { type: "error", message: "Busy", code: "AI_OVERLOADED" },
    ],
    ["[DONE]", { type: "done" }],
    ['{"text":', null],
    ["null", null],
    ['{"somethingNew":1}', null],
  ])("%s", (data, expected) => {
    expect(parseChatEvent(data)).toEqual(expected);
  });
});

describe("readChatEvents", () => {
  const expected = [
    { type: "text", text: "Prix: 5 €" },
    { type: "citations", citations: [] },
    { type: "done" },
  ];

  test.each(["\n", "\r\n"])(
    "survives a cut after every byte (%j)",
    async (nl) => {
      const bytes = encode(
        `data: {"text":"Prix: 5 €"}${nl}${nl}data: {"citations":[]}${nl}${nl}data: [DONE]${nl}${nl}`,
      );
      const chunks = Array.from(bytes, (byte) => new Uint8Array([byte]));
      expect(await readAll(streamOf(...chunks))).toEqual(expected);
    },
  );

  test("reads a last event that has no closing blank line", async () => {
    const body = streamOf(encode('data: {"text":"a"}\n\ndata: [DONE]'));
    expect(await readAll(body)).toEqual([
      { type: "text", text: "a" },
      { type: "done" },
    ]);
  });

  test("closes the connection when the reader stops early", async () => {
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      start: (c) => c.enqueue(encode("data: [DONE]\n\n")),
      cancel: () => {
        cancelled = true;
      },
    });
    for await (const event of readChatEvents(body)) {
      if (event.type === "done") break;
    }
    expect(cancelled).toBe(true);
  });
});
