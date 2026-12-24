"use client";

import React, { useEffect, useRef, useState } from "react";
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
      <div className="h-full overflow-y-auto">
        <div className="mx-auto flex min-h-full max-w-2xl flex-col justify-center px-4 py-10 sm:px-6">
          <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">
            {isWorkspaceEmpty
              ? "Add a document, then ask about it."
              : "Ask your documents."}
          </h2>
          <p className="mt-3 mb-8 max-w-[52ch] text-muted-foreground">
            {isWorkspaceEmpty
              ? "PDF, Word and text files work. You can ask as soon as a file is marked Ready."
              : "Each answer has numbers that open the passage they came from."}
          </p>
          <ChatComposer size="lg" placeholder="Type a question" {...composer} />
          {!isWorkspaceEmpty && <div className="mt-4">{scopePicker}</div>}
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <div
        ref={scrollerRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto"
      >
        <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-10">
          {messages.map((message, i) => (
            <Message
              key={message.id}
              message={message}
              onRetry={i === messages.length - 1 ? handleRetry : undefined}
            />
          ))}
        </div>
      </div>

      <div className="border-t">
        <div className="mx-auto max-w-3xl px-4 pt-3 pb-4 sm:px-6">
          <ChatComposer placeholder="Ask a follow-up" {...composer} />
          <div className="mt-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
            {scopePicker}
            <p className="text-xs text-muted-foreground">
              Answers can be wrong. Check the source for anything important.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
