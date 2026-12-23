import React from "react";
import { AlertCircle, RotateCcw, Sparkles } from "lucide-react";
import { Citation } from "@/components/chat/Citation";
import { MessageContent } from "@/components/chat/MessageContent";
import { RetrievalInspector } from "@/components/chat/RetrievalInspector";
import type { ChatMessage } from "@/lib/types";

function TypingIndicator() {
  return (
    <span
      role="status"
      aria-label="Answering"
      className="inline-flex gap-1.5 items-center h-6"
    >
      <span className="w-1.5 h-1.5 rounded-full bg-indigo-500/50 animate-bounce [animation-delay:-0.3s]" />
      <span className="w-1.5 h-1.5 rounded-full bg-indigo-500/50 animate-bounce [animation-delay:-0.15s]" />
      <span className="w-1.5 h-1.5 rounded-full bg-indigo-500/50 animate-bounce" />
    </span>
  );
}

/** Says why an answer is missing or incomplete, and offers another try. */
function MessageNotice({
  message: { status, error },
  onRetry,
}: {
  message: ChatMessage;
  onRetry?: () => void;
}) {
  if (status === "streaming" || status === "done") return null;

  const text = {
    error: error?.message,
    interrupted: "The connection was lost, so this answer is incomplete.",
    stopped: "You stopped this answer.",
  }[status];
  const isStopped = status === "stopped";
  const canRetry = status !== "error" || error?.canRetry;

  return (
    <div
      role={isStopped ? "status" : "alert"}
      className={`mt-2 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm ${
        isStopped ? "text-zinc-500" : "text-red-400"
      }`}
    >
      <span className="inline-flex items-center gap-1.5">
        {!isStopped && <AlertCircle className="w-4 h-4 shrink-0" />}
        {text}
      </span>
      {canRetry && onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-400 hover:text-indigo-300"
        >
          <RotateCcw className="w-3 h-3" />
          Try again
        </button>
      )}
    </div>
  );
}

/** Pass `onRetry` only to a message that can be asked again. */
export function Message({
  message,
  onRetry,
}: {
  message: ChatMessage;
  onRetry?: () => void;
}) {
  const { role, content, citations, metadata, status } = message;
  const isUser = role === "user";

  return (
    <div className="mb-8 flex gap-3 sm:gap-4">
      <div
        aria-hidden
        className={`shrink-0 w-8 h-8 rounded-full flex items-center justify-center text-xs font-semibold ${
          isUser
            ? "bg-zinc-800 text-zinc-300"
            : "bg-indigo-500/20 text-indigo-400 border border-indigo-500/20"
        }`}
      >
        {isUser ? "U" : <Sparkles className="w-4 h-4" />}
      </div>
      <div className="flex-1 min-w-0 pt-1">
        <div className="text-xs font-semibold text-zinc-500 uppercase tracking-wider mb-2">
          {isUser ? "You" : "DocuSense AI"}
        </div>
        <div className="leading-relaxed whitespace-pre-wrap break-words text-[15px] text-zinc-200">
          {status === "streaming" && !content ? (
            <TypingIndicator />
          ) : (
            <MessageContent content={content} citations={citations} />
          )}
        </div>

        <MessageNotice message={message} onRetry={onRetry} />

        {citations && citations.length > 0 && (
          <div className="mt-4 flex flex-wrap gap-2">
            {citations.map((citation, i) => (
              <Citation
                key={citation.chunkId}
                citation={citation}
                number={i + 1}
                variant="badge"
              />
            ))}
          </div>
        )}

        {metadata && <RetrievalInspector metadata={metadata} />}
      </div>
    </div>
  );
}
