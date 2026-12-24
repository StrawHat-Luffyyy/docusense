"use client";

import React, { useEffect, useRef, useState } from "react";
import { Check, History, Pencil, Trash2 } from "lucide-react";
import { Popover } from "radix-ui";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import {
  useConversations,
  useDeleteConversation,
  useRenameConversation,
} from "@/hooks/useConversations";
import { getErrorMessage } from "@/lib/api/errors";
import { getRelativeTime } from "@/lib/format";
import type { ConversationSummary } from "@/lib/types";

// Same limit as the server
const MAX_TITLE_LENGTH = 100;

/** The button that opens the list of saved chats. */
export function ConversationMenu({
  activeId,
  onOpen,
  onDeleted,
}: {
  activeId: string | null;
  onOpen: (id: string) => void;
  onDeleted: (id: string) => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [toDelete, setToDelete] = useState<ConversationSummary | null>(null);
  const { data: chats, error, refetch } = useConversations();
  const deleteChat = useDeleteConversation(onDeleted);

  return (
    <Popover.Root open={isOpen} onOpenChange={setIsOpen}>
      <Popover.Trigger className="flex shrink-0 items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium text-zinc-300 hover:bg-white/5 transition-colors">
        <History className="w-4 h-4" />
        Chats
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={8}
          collisionPadding={16}
          aria-label="Saved chats"
          onEscapeKeyDown={(e) => {
            // While renaming, Escape ends that and not the whole list
            if (e.target instanceof HTMLInputElement) e.preventDefault();
          }}
          className="z-50 w-80 max-w-[calc(100vw-2rem)] max-h-[min(28rem,var(--radix-popover-content-available-height))] overflow-y-auto rounded-xl border border-white/10 bg-zinc-900 shadow-xl p-2 outline-none [color-scheme:dark] animate-in fade-in duration-200"
        >
          {!chats && !error && (
            <p className="p-3 text-sm text-zinc-400">Loading chats...</p>
          )}
          {!chats && error && (
            <div role="alert" className="p-3 text-sm text-red-400">
              <p>{getErrorMessage(error, "Couldn't load your chats.")}</p>
              <button
                type="button"
                onClick={() => void refetch()}
                className="mt-1 text-xs font-medium text-indigo-400 hover:text-indigo-300"
              >
                Try again
              </button>
            </div>
          )}
          {chats?.length === 0 && (
            <p className="p-3 text-sm text-zinc-400">
              No saved chats yet. Only you can see your chats.
            </p>
          )}
          {chats && chats.length > 0 && (
            <ul className="space-y-0.5">
              {chats.map((chat) => (
                <ConversationRow
                  key={chat.id}
                  chat={chat}
                  isActive={chat.id === activeId}
                  onOpen={() => {
                    setIsOpen(false);
                    onOpen(chat.id);
                  }}
                  onDelete={() => setToDelete(chat)}
                />
              ))}
            </ul>
          )}

          {/* Inside the popover, so that it stays open and focus returns to it */}
          {toDelete && (
            <ConfirmDialog
              title="Delete chat?"
              description={`"${toDelete.title}" will be permanently removed. This can't be undone.`}
              onConfirm={() => {
                deleteChat(toDelete.id);
                setToDelete(null);
              }}
              onCancel={() => setToDelete(null)}
            />
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function ConversationRow({
  chat,
  isActive,
  onOpen,
  onDelete,
}: {
  chat: ConversationSummary;
  isActive: boolean;
  onOpen: () => void;
  onDelete: () => void;
}) {
  const [isRenaming, setIsRenaming] = useState(false);
  const renameButton = useRef<HTMLButtonElement>(null);
  const hasRenamed = useRef(false);
  const rename = useRenameConversation();

  // The form had the focus and is gone now
  useEffect(() => {
    if (isRenaming) hasRenamed.current = true;
    else if (hasRenamed.current) renameButton.current?.focus();
  }, [isRenaming]);

  if (isRenaming) {
    const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const title = String(new FormData(e.currentTarget).get("title")).trim();
      if (title && title !== chat.title) rename({ id: chat.id, title });
      setIsRenaming(false);
    };
    return (
      <li>
        <form
          onSubmit={handleSubmit}
          className="flex items-center gap-1 rounded-lg bg-white/5 px-2 py-1.5"
        >
          <input
            name="title"
            defaultValue={chat.title}
            maxLength={MAX_TITLE_LENGTH}
            aria-label="Chat title"
            autoFocus
            onFocus={(e) => e.target.select()}
            onKeyDown={(e) => {
              if (e.key === "Escape") setIsRenaming(false);
            }}
            className="min-w-0 flex-1 rounded bg-zinc-950 border border-white/10 px-2 py-1 text-sm text-zinc-100 outline-none focus:border-indigo-500/50"
          />
          <button
            type="submit"
            aria-label="Save title"
            className="p-2 text-indigo-400 hover:text-indigo-300"
          >
            <Check className="w-3.5 h-3.5" />
          </button>
        </form>
      </li>
    );
  }

  return (
    <li
      className={`flex items-center rounded-lg transition-colors ${
        isActive ? "bg-white/10" : "hover:bg-white/5"
      }`}
    >
      <button
        type="button"
        onClick={onOpen}
        aria-current={isActive || undefined}
        title={chat.title}
        className="min-w-0 flex-1 px-3 py-2 text-left"
      >
        <span className="block truncate text-sm text-zinc-200">
          {chat.title}
        </span>
        <span className="block text-[11px] text-zinc-400">
          {getRelativeTime(chat.updatedAt)}
        </span>
      </button>
      <button
        ref={renameButton}
        type="button"
        onClick={() => setIsRenaming(true)}
        aria-label={`Rename ${chat.title}`}
        title="Rename chat"
        className="shrink-0 p-2 text-zinc-500 hover:text-zinc-200 transition-colors"
      >
        <Pencil className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        onClick={onDelete}
        aria-label={`Delete ${chat.title}`}
        title="Delete chat"
        className="shrink-0 p-2 mr-1 text-zinc-500 hover:text-red-400 transition-colors"
      >
        <Trash2 className="w-3.5 h-3.5" />
      </button>
    </li>
  );
}
