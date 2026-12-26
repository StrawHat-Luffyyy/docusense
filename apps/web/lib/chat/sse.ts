import type { Citation, RetrievalMetadata } from "@/lib/types";

/** What the chat endpoint sends, one per `data:` event. */
export type ChatEvent =
  | { type: "conversation"; id: string }
  | { type: "text"; text: string }
  /** The answer starts over: forget the text so far */
  | { type: "restart" }
  | { type: "citations"; citations: Citation[] }
  | { type: "metadata"; metadata: RetrievalMetadata }
  | { type: "error"; message: string; code?: string }
  | { type: "done" };

/**
 * Splits streamed text into server-sent events. Call it with everything not
 * yet consumed, and prepend the returned `rest` to the next chunk.
 */
export function splitSseEvents(buffer: string): {
  data: string[];
  rest: string;
} {
  const blocks = buffer.split(/\r?\n\r?\n/);
  const rest = blocks.pop() ?? "";
  const data = blocks
    .map((block) =>
      block
        .split(/\r?\n/)
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice("data:".length).replace(/^ /, ""))
        .join("\n"),
    )
    .filter((payload) => payload !== "");
  return { data, rest };
}

/** Reads one event payload. Null for anything malformed or unknown. */
export function parseChatEvent(data: string): ChatEvent | null {
  if (data.trim() === "[DONE]") return { type: "done" };

  let payload: unknown;
  try {
    payload = JSON.parse(data);
  } catch {
    return null;
  }
  if (typeof payload !== "object" || payload === null) return null;

  const { conversationId, text, restart, citations, metadata, error, code } =
    payload as Record<string, unknown>;
  if (error) {
    return {
      type: "error",
      message:
        typeof error === "string"
          ? error
          : "Something went wrong while answering.",
      code: typeof code === "string" ? code : undefined,
    };
  }
  if (typeof conversationId === "string") {
    return { type: "conversation", id: conversationId };
  }
  if (typeof text === "string") return { type: "text", text };
  if (restart === true) return { type: "restart" };
  if (Array.isArray(citations)) return { type: "citations", citations };
  if (typeof metadata === "object" && metadata !== null) {
    return { type: "metadata", metadata: metadata as RetrievalMetadata };
  }
  return null;
}

/** Decodes a response body into chat events, whatever way the bytes are cut up. */
export async function* readChatEvents(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<ChatEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let ended = false;

  try {
    while (!ended) {
      const { value, done } = await reader.read();
      ended = done;
      buffer += done
        ? // The last event may lack its closing blank line
          `${decoder.decode()}\n\n`
        : decoder.decode(value, { stream: true });

      const { data, rest } = splitSseEvents(buffer);
      buffer = rest;
      for (const payload of data) {
        const event = parseChatEvent(payload);
        if (event) yield event;
      }
    }
  } finally {
    // Closes the connection when the reader stops early
    await reader.cancel().catch(() => {});
  }
}
