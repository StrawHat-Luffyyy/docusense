"use client";

import React, { useState } from "react";
import { ArrowUp, Square } from "lucide-react";

// Same limit as the server
const MAX_MESSAGE_LENGTH = 4000;

const STYLES = {
  hero: {
    box: "relative flex items-center bg-zinc-900 border border-white/10 rounded-3xl px-4 sm:px-6 py-4 shadow-2xl",
    input:
      "min-w-0 flex-1 bg-transparent border-none outline-none text-zinc-100 text-base sm:text-lg placeholder:text-zinc-500",
    button:
      "ml-3 h-10 w-10 shrink-0 flex items-center justify-center rounded-full bg-indigo-500 text-white hover:bg-indigo-400 hover:scale-105 disabled:opacity-50 disabled:hover:scale-100 transition-all shadow-lg",
    icon: "w-5 h-5",
  },
  compact: {
    box: "flex items-center gap-3 rounded-2xl border border-white/10 bg-zinc-900 px-4 py-3 focus-within:border-indigo-500/50 focus-within:ring-1 focus-within:ring-indigo-500/50 transition-all shadow-lg",
    input:
      "min-w-0 flex-1 bg-transparent outline-none text-zinc-100 placeholder:text-zinc-500",
    button:
      "h-8 w-8 shrink-0 flex items-center justify-center rounded-lg bg-indigo-500 text-white hover:bg-indigo-400 disabled:opacity-50 transition-colors",
    icon: "w-4 h-4",
  },
};

/** The question box. The send button becomes Stop while an answer streams in. */
export function ChatComposer({
  variant,
  placeholder,
  isStreaming,
  onSend,
  onStop,
}: {
  variant: keyof typeof STYLES;
  placeholder: string;
  isStreaming: boolean;
  onSend: (question: string) => void;
  onStop: () => void;
}) {
  const [input, setInput] = useState("");
  const styles = STYLES[variant];
  const question = input.trim();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!question || isStreaming) return;
    setInput("");
    onSend(question);
  };

  return (
    <form onSubmit={handleSubmit} className="relative group">
      {variant === "hero" && (
        <div className="absolute -inset-1 rounded-3xl bg-gradient-to-r from-indigo-500/30 to-purple-500/30 blur opacity-30 group-focus-within:opacity-100 transition duration-500" />
      )}
      <div className={styles.box}>
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={placeholder}
          aria-label="Your question"
          maxLength={MAX_MESSAGE_LENGTH}
          className={styles.input}
          autoFocus
        />
        {isStreaming ? (
          <button
            key="stop"
            type="button"
            onClick={onStop}
            aria-label="Stop answering"
            title="Stop answering"
            className={styles.button}
          >
            <Square className="w-3.5 h-3.5 fill-current" />
          </button>
        ) : (
          <button
            key="send"
            type="submit"
            disabled={!question}
            aria-label="Send question"
            className={styles.button}
          >
            <ArrowUp className={styles.icon} />
          </button>
        )}
      </div>
    </form>
  );
}
