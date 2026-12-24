import React from "react";
import { AlertCircle, RotateCcw } from "lucide-react";
import { Citation } from "@/components/chat/Citation";
import { MessageContent } from "@/components/chat/MessageContent";
import { RetrievalInspector } from "@/components/chat/RetrievalInspector";
import { textButtonClass } from "@/components/ui/Button";
import type { ChatMessage } from "@/lib/types";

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
      className={`mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm ${
        isStopped ? "text-muted-foreground" : "text-destructive"
      }`}
    >
      <span className="inline-flex items-center gap-1.5">
        {!isStopped && <AlertCircle aria-hidden className="size-4 shrink-0" />}
        {text}
      </span>
      {canRetry && onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className={`inline-flex items-center gap-1.5 ${textButtonClass}`}
        >
          <RotateCcw aria-hidden className="size-3.5" />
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

  if (role === "user") {
    return (
      <h3 className="mb-4 text-xl leading-snug font-semibold tracking-tight break-words whitespace-pre-wrap">
        {content}
      </h3>
    );
  }

  return (
    <div className="mb-12">
      <div className="max-w-[68ch] leading-7 break-words whitespace-pre-wrap">
        {status === "streaming" && !content ? (
          <span role="status" className="animate-pulse text-muted-foreground">
            Searching your documents...
          </span>
        ) : (
          <MessageContent content={content} citations={citations} />
        )}
      </div>

      <MessageNotice message={message} onRetry={onRetry} />

      {citations && citations.length > 0 && (
        <ol aria-label="Sources" className="mt-6 divide-y border-y">
          {citations.map((citation, i) => (
            <li key={citation.chunkId}>
              <Citation citation={citation} number={i + 1} variant="row" />
            </li>
          ))}
        </ol>
      )}

      {metadata && <RetrievalInspector metadata={metadata} />}
    </div>
  );
}
