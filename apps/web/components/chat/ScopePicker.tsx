"use client";

import React from "react";
import { AlertCircle, ChevronDown, Files } from "lucide-react";
import { Popover } from "radix-ui";
import { useDocuments } from "@/hooks/useWorkspace";

// Same limit as the server
const MAX_DOCUMENTS = 20;

const ROW =
  "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-zinc-200 hover:bg-white/5 has-disabled:opacity-50";

/**
 * Shows which documents the next question searches, and lets the user choose
 * them. An empty list means all documents.
 */
export function ScopePicker({
  documentIds,
  onChange,
}: {
  documentIds: string[];
  onChange: (documentIds: string[]) => void;
}) {
  const { data: documents } = useDocuments();
  const indexed = documents?.filter((doc) => doc.status === "INDEXED") ?? [];
  const chosen = indexed.filter((doc) => documentIds.includes(doc.id));

  // Unknown until the documents are loaded
  const missing = documents ? documentIds.length - chosen.length : 0;
  const isAll = documentIds.length === 0;
  const isNoneLeft = missing > 0 && chosen.length === 0;
  const count = documentIds.length - missing;

  let label = `${count} document${count === 1 ? "" : "s"}`;
  if (isAll) label = "All documents";
  else if (chosen.length === 1 && count === 1) label = chosen[0].filename;

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-400">
      <Popover.Root>
        <Popover.Trigger
          aria-label={`Documents to search: ${label}`}
          className="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1.5 font-medium text-zinc-300 hover:bg-white/5 transition-colors"
        >
          <Files className="w-3.5 h-3.5 shrink-0 text-indigo-400" />
          <span className="truncate">{label}</span>
          <ChevronDown className="w-3 h-3 shrink-0" />
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            side="top"
            align="start"
            sideOffset={8}
            collisionPadding={16}
            aria-label="Documents to search"
            className="z-50 w-80 max-w-[calc(100vw-2rem)] max-h-[min(24rem,var(--radix-popover-content-available-height))] overflow-y-auto rounded-xl border border-white/10 bg-zinc-900 shadow-xl p-2 outline-none [color-scheme:dark] animate-in fade-in duration-200"
          >
            <label className={ROW}>
              <input
                type="checkbox"
                checked={isAll}
                // Unticking it alone would choose nothing
                onChange={() => onChange([])}
                className="accent-indigo-500"
              />
              All documents
            </label>
            <div className="my-1 border-t border-white/5" />
            {indexed.map((doc) => {
              const isChosen = documentIds.includes(doc.id);
              return (
                <label key={doc.id} className={ROW} title={doc.filename}>
                  <input
                    type="checkbox"
                    checked={isChosen}
                    disabled={!isChosen && documentIds.length >= MAX_DOCUMENTS}
                    onChange={() =>
                      onChange(
                        isChosen
                          ? documentIds.filter((id) => id !== doc.id)
                          : [...documentIds, doc.id],
                      )
                    }
                    className="shrink-0 accent-indigo-500"
                  />
                  <span className="truncate">{doc.filename}</span>
                </label>
              );
            })}
            <p className="px-3 py-2 text-xs text-zinc-500">
              {indexed.length === 0
                ? "No documents are ready to search yet."
                : `Choose up to ${MAX_DOCUMENTS} documents.`}
            </p>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>

      {missing > 0 && (
        <p role="status" className="flex items-start gap-1.5">
          <AlertCircle className="mt-px w-3.5 h-3.5 shrink-0 text-red-400" />
          <span>
            {isNoneLeft
              ? "The chosen documents can't be searched. They may have been deleted. "
              : `${missing} chosen document${missing === 1 ? "" : "s"} can't be searched and may have been deleted.`}
            {isNoneLeft && (
              <button
                type="button"
                onClick={() => onChange([])}
                className="font-medium text-indigo-400 hover:text-indigo-300"
              >
                Search all documents
              </button>
            )}
          </span>
        </p>
      )}
    </div>
  );
}
