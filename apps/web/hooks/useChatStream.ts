import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/api/client";
import { ApiError, getErrorMessage, parseErrorBody } from "@/lib/api/errors";
import { readChatEvents } from "@/lib/chat/sse";
import type { ChatMessage } from "@/lib/types";

// Asking again gives the same result until something else changes
const NOT_RETRYABLE = new Set(["QUERY_LIMIT"]);

const FALLBACK_ERROR = "Failed to get a response. Please try again.";

function toMessageError(error: unknown): ChatMessage["error"] {
  const code = error instanceof ApiError ? error.code : undefined;
  return {
    message: getErrorMessage(error, FALLBACK_ERROR),
    canRetry: !code || !NOT_RETRYABLE.has(code),
  };
}

async function openStream(message: string, signal: AbortSignal) {
  const response = await apiFetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message }),
    signal,
  });
  if (!response.ok || !response.body) {
    const body = await response.json().catch(() => null);
    const { message: text, code } = parseErrorBody(body);
    throw new ApiError(text ?? FALLBACK_ERROR, response.status, code);
  }
  return response.body;
}

/**
 * One chat: its messages, and sending, stopping and retrying questions.
 * `onAnswerStarted` runs once the server has accepted a question.
 */
export function useChatStream({
  onAnswerStarted,
}: { onAnswerStarted?: () => void } = {}) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const controllerRef = useRef<AbortController | null>(null);

  useEffect(() => () => controllerRef.current?.abort(), []);

  const ask = useCallback(
    async (question: string, answerId: string) => {
      const controller = new AbortController();
      controllerRef.current = controller;
      setIsStreaming(true);

      const update = (patch: Partial<ChatMessage>) =>
        setMessages((prev) =>
          prev.map((m) => (m.id === answerId ? { ...m, ...patch } : m)),
        );

      let hasStarted = false;
      let content = "";
      // Holds unless the server says otherwise before the stream ends
      let result: Partial<ChatMessage> = { status: "interrupted" };

      try {
        const body = await openStream(question, controller.signal);
        hasStarted = true;
        onAnswerStarted?.();

        for await (const event of readChatEvents(body)) {
          if (event.type === "text") {
            content += event.text;
            update({ content });
          } else if (event.type === "citations") {
            update({ citations: event.citations });
          } else if (event.type === "metadata") {
            update({ metadata: event.metadata });
          } else if (event.type === "error") {
            throw new ApiError(event.message, undefined, event.code);
          } else {
            if (!content) throw new ApiError("No answer came back. Try again.");
            result = { status: "done" };
            break;
          }
        }
      } catch (error) {
        // A connection that drops mid-answer is an interrupted answer
        if (!hasStarted || error instanceof ApiError) {
          result = { status: "error", error: toMessageError(error) };
        }
      }

      if (controller.signal.aborted) result = { status: "stopped" };
      update(result);
      controllerRef.current = null;
      setIsStreaming(false);
    },
    [onAnswerStarted],
  );

  const send = useCallback(
    (question: string) => {
      if (controllerRef.current) return;
      const answerId = crypto.randomUUID();
      setMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: "user",
          content: question,
          status: "done",
        },
        { id: answerId, role: "assistant", content: "", status: "streaming" },
      ]);
      void ask(question, answerId);
    },
    [ask],
  );

  const stop = useCallback(() => controllerRef.current?.abort(), []);

  /** Asks the last question again, replacing its answer. */
  const retry = useCallback(() => {
    const answer = messages.at(-1);
    const question = messages.at(-2);
    if (controllerRef.current || !answer || question?.role !== "user") return;
    setMessages((prev) => [
      ...prev.slice(0, -1),
      { id: answer.id, role: "assistant", content: "", status: "streaming" },
    ]);
    void ask(question.content, answer.id);
  }, [ask, messages]);

  return { messages, isStreaming, send, stop, retry };
}
