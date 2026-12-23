"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useAuth } from "@clerk/nextjs";
import axios from "axios";
import { Loader2, SquarePen } from "lucide-react";
import ChatInterface, {
  type ChatInterfaceProps,
} from "@/components/chat/ChatInterface";
import { ConversationMenu } from "@/components/chat/ConversationMenu";
import {
  useConversation,
  useConversations,
  useRefreshConversations,
} from "@/hooks/useConversations";
import { getErrorMessage } from "@/lib/api/errors";
import type { MessageStatus } from "@/lib/types";

// The server saves a stopped answer only once it notices that nobody listens
const SAVE_AFTER_STOP_MS = 1500;

/** `key` stays the same when a new chat gets its id with the first answer. */
interface OpenChat {
  key: string;
  id: string | null;
  isSaved: boolean;
}

const newChat = (): OpenChat => ({
  key: crypto.randomUUID(),
  id: null,
  isSaved: false,
});
const savedChat = (id: string): OpenChat => ({ key: id, id, isSaved: true });

// Remembers the open chat of this tab, so that a refresh does not lose it.
// Storage can be blocked, and then a refresh starts a new chat.
const storageKey = (orgId: string) => `docusense:chat:${orgId}`;

function readOpenChat(orgId: string): OpenChat {
  try {
    const id = sessionStorage.getItem(storageKey(orgId));
    return id ? savedChat(id) : newChat();
  } catch {
    return newChat();
  }
}

function storeOpenChat(orgId: string, id: string | null) {
  try {
    if (id) sessionStorage.setItem(storageKey(orgId), id);
    else sessionStorage.removeItem(storageKey(orgId));
  } catch {}
}

/**
 * The chat column: the open chat, and the saved ones to switch to. Mount it
 * with a key per organization.
 */
export function ChatPanel(
  props: Pick<ChatInterfaceProps, "onAnswerStarted" | "isWorkspaceEmpty">,
) {
  const orgId = useAuth().orgId ?? "";
  const [chat, setChat] = useState(() => readOpenChat(orgId));
  const { data: chats } = useConversations();
  const refreshChats = useRefreshConversations();

  useEffect(() => storeOpenChat(orgId, chat.id), [orgId, chat.id]);

  const { key } = chat;
  const handleConversationId = useCallback(
    (id: string) =>
      // The user may have moved on to another chat
      setChat((open) => (open.key === key ? { ...open, id } : open)),
    [key],
  );

  const handleAnswerEnded = useCallback(
    (status: MessageStatus) => {
      void refreshChats();
      if (status === "stopped" || status === "interrupted") {
        setTimeout(() => void refreshChats(), SAVE_AFTER_STOP_MS);
      }
    },
    [refreshChats],
  );

  const startNewChat = () => setChat(newChat());
  const chatProps = {
    ...props,
    onConversationId: handleConversationId,
    onAnswerEnded: handleAnswerEnded,
  };

  return (
    <div className="flex h-full flex-col bg-zinc-950">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-white/5 px-2 sm:px-4">
        <ConversationMenu
          activeId={chat.id}
          onOpen={(id) => {
            if (id !== chat.id) setChat(savedChat(id));
          }}
          onDeleted={(id) =>
            setChat((open) => (open.id === id ? newChat() : open))
          }
        />
        <h2 className="min-w-0 flex-1 truncate text-center text-sm text-zinc-400">
          {chats?.find(({ id }) => id === chat.id)?.title ?? "New chat"}
        </h2>
        <button
          type="button"
          onClick={startNewChat}
          className="flex shrink-0 items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium text-zinc-300 hover:bg-white/5 transition-colors"
        >
          <SquarePen className="w-4 h-4" />
          New chat
        </button>
      </div>

      {/* The key gives every chat its own state. Leaving one stops its answer */}
      <div className="min-h-0 flex-1">
        {chat.isSaved && chat.id ? (
          <SavedChat
            key={key}
            id={chat.id}
            onNewChat={startNewChat}
            {...chatProps}
          />
        ) : (
          <ChatInterface key={key} {...chatProps} />
        )}
      </div>
    </div>
  );
}

/** Loads a saved chat before showing it. */
function SavedChat({
  id,
  onNewChat,
  ...chatProps
}: { id: string; onNewChat: () => void } & ChatInterfaceProps) {
  // The id changes when a chat that was deleted elsewhere continues in a new one
  const [savedId] = useState(id);
  const { data, error, refetch } = useConversation(savedId);

  if (data) return <ChatInterface conversation={data} {...chatProps} />;

  if (!error) {
    return (
      <div className="flex h-full items-center justify-center">
        <Loader2
          role="status"
          aria-label="Loading chat"
          className="h-6 w-6 animate-spin text-zinc-500"
        />
      </div>
    );
  }

  const isGone = axios.isAxiosError(error) && error.response?.status === 404;
  return (
    <div
      role="alert"
      className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center text-sm text-zinc-400"
    >
      <p>
        {isGone
          ? "This chat is no longer available."
          : getErrorMessage(
              error,
              "Couldn't load this chat. Please try again.",
            )}
      </p>
      <button
        type="button"
        onClick={isGone ? onNewChat : () => void refetch()}
        className="text-xs font-medium text-indigo-400 hover:text-indigo-300"
      >
        {isGone ? "Start a new chat" : "Try again"}
      </button>
    </div>
  );
}
