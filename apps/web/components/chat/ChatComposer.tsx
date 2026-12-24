"use client";

import React, { useState } from "react";
import { ArrowUp, Square } from "lucide-react";
import { Button } from "@/components/ui/Button";

// Same limit as the server
const MAX_MESSAGE_LENGTH = 4000;

/** The question box. The send button becomes Stop while an answer streams in. */
export function ChatComposer({
  size = "md",
  placeholder,
  isStreaming,
  onSend,
  onStop,
}: {
  size?: "md" | "lg";
  placeholder: string;
  isStreaming: boolean;
  onSend: (question: string) => void;
  onStop: () => void;
}) {
  const [input, setInput] = useState("");
  const question = input.trim();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!question || isStreaming) return;
    setInput("");
    onSend(question);
  };

  return (
    <form
      onSubmit={handleSubmit}
      className={`flex items-center gap-2 rounded border border-input bg-card pr-2 transition-colors focus-within:border-foreground ${
        size === "lg" ? "h-16 pl-5" : "h-13 pl-4"
      }`}
    >
      <input
        type="text"
        value={input}
        onChange={(e) => setInput(e.target.value)}
        placeholder={placeholder}
        aria-label="Your question"
        maxLength={MAX_MESSAGE_LENGTH}
        // The box around it shows the focus
        className={`h-full min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground ${
          size === "lg" ? "text-lg" : "text-base"
        }`}
        autoFocus
      />
      {isStreaming ? (
        <Button
          key="stop"
          size="icon"
          onClick={onStop}
          aria-label="Stop answering"
          title="Stop answering"
        >
          <Square aria-hidden className="size-3.5 fill-current" />
        </Button>
      ) : (
        <Button
          key="send"
          type="submit"
          variant="primary"
          size="icon"
          disabled={!question}
          aria-label="Send question"
        >
          <ArrowUp aria-hidden className="size-4.5" />
        </Button>
      )}
    </form>
  );
}
