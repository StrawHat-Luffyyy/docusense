"use client";

import React, { useEffect, useRef, useState } from "react";
import { Sparkles } from "lucide-react";
import { ChatComposer } from "@/components/chat/ChatComposer";
import { Message } from "@/components/chat/Message";
import { ScopePicker } from "@/components/chat/ScopePicker";
import { useChatStream, type ChatStreamOptions } from "@/hooks/useChatStream";

/** This close to the end counts as being there. */
const AT_END_PX = 40;

export interface ChatInterfaceProps extends Omit<
  ChatStreamOptions,
  "documentIds"
> {
  /** True when the workspace has no documents to ask about. */
  isWorkspaceEmpty?: boolean;
}

export default function ChatInterface({
  isWorkspaceEmpty = false,
  ...chat
}: ChatInterfaceProps) {
  const [documentIds, setDocumentIds] = useState(
    chat.conversation?.documentIds ?? [],
  );
  const { messages, isStreaming, send, stop, retry } = useChatStream({
    ...chat,
    documentIds,
  });
  const scrollerRef = useRef<HTMLDivElement>(null);
  const lastScrollTop = useRef(0);
  const isFollowing = useRef(true);

  // Follows the answer, until the reader scrolls up to read something else
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (scroller && isFollowing.current) {
      scroller.scrollTop = scroller.scrollHeight;
    }
  }, [messages]);

  const handleScroll = ({ currentTarget }: React.UIEvent<HTMLDivElement>) => {
    const { scrollTop, scrollHeight, clientHeight } = currentTarget;
    if (scrollHeight - scrollTop - clientHeight < AT_END_PX) {
      isFollowing.current = true;
    } else if (scrollTop < lastScrollTop.current) {
      isFollowing.current = false;
    }
    lastScrollTop.current = scrollTop;
  };

  const follow = () => (isFollowing.current = true);
  const composer = {
    isStreaming,
    onSend: (question: string) => {
      follow();
      send(question);
    },
    onStop: stop,
  };
  const handleRetry = () => {
    follow();
    retry();
  };
  const scopePicker = (
    <ScopePicker documentIds={documentIds} onChange={setDocumentIds} />
  );

  if (messages.length === 0) {
    return (
      <div className="flex flex-col h-full overflow-y-auto bg-zinc-950 relative">
        <div className="flex-1 flex flex-col items-center justify-center p-6 relative">
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-indigo-500/10 via-zinc-950 to-zinc-950 pointer-events-none" />

          <div className="max-w-2xl w-full flex flex-col items-center text-center relative z-10 animate-fade-in-up">
            <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-indigo-500/20 to-purple-600/20 border border-indigo-500/20 flex items-center justify-center mb-6 shadow-2xl shadow-indigo-500/10">
              <Sparkles className="w-8 h-8 text-indigo-400" />
            </div>

            <h2 className="text-3xl md:text-4xl font-semibold text-white tracking-tight mb-4">
              How can I help you?
            </h2>
            <p className="text-zinc-400 text-base sm:text-lg max-w-xl mb-8 sm:mb-12">
              Ask questions about your uploaded documents, extract insights, or
              summarize complex topics.
            </p>

            <div className="w-full max-w-3xl">
              <ChatComposer
                variant="hero"
                placeholder="Ask anything about your documents..."
                {...composer}
              />
              {!isWorkspaceEmpty && (
                <div className="mt-4 text-left">{scopePicker}</div>
              )}
            </div>

            {isWorkspaceEmpty && (
              <div className="mt-12 rounded-2xl border border-dashed border-white/10 p-6 text-center bg-white/5 max-w-lg mx-auto animate-in fade-in duration-300">
                <p className="text-sm text-zinc-400">
                  Upload a document in the Knowledge Library to start asking
                  questions about it.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full bg-zinc-950 relative">
      <div
        ref={scrollerRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto"
      >
        <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 sm:py-12">
          {messages.map((message, i) => (
            <Message
              key={message.id}
              message={message}
              onRetry={i === messages.length - 1 ? handleRetry : undefined}
            />
          ))}
        </div>
      </div>

      <div className="border-t border-white/5 bg-zinc-950/80 backdrop-blur-md pt-4 pb-6">
        <div className="max-w-4xl mx-auto px-4 sm:px-6">
          <div className="mb-3">{scopePicker}</div>
          <ChatComposer
            variant="compact"
            placeholder="Ask a follow-up..."
            {...composer}
          />
          <div className="mt-2 text-center">
            <p className="text-[10px] text-zinc-500 font-medium">
              DocuSense AI can make mistakes. Verify important information with
              the source citations.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
