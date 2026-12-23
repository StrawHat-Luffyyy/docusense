"use client";

import React from "react";
import { FileText, X } from "lucide-react";
import { Popover } from "radix-ui";
import type { Citation as CitationData } from "@/lib/types";

/**
 * A numbered source that opens a popover with its details. `inline` is the
 * small number inside the answer, `badge` the labelled pill below it.
 */
export function Citation({
  citation,
  number,
  variant,
}: {
  citation: CitationData;
  number: number;
  variant: "inline" | "badge";
}) {
  const { documentName, pageNumber } = citation;

  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        {variant === "inline" ? (
          <button
            type="button"
            aria-label={`Source ${number}: ${documentName}`}
            title={`Source: ${documentName}`}
            className="relative -top-1.5 inline-flex items-center justify-center text-[9px] font-bold h-3.5 min-w-3.5 px-0.5 rounded bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-400 border border-indigo-500/20 hover:border-indigo-500/40 transition-colors mx-0.5 select-none cursor-pointer"
          >
            {number}
          </button>
        ) : (
          <button
            type="button"
            title={`Source: ${documentName}`}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-indigo-500/10 text-indigo-400 hover:bg-indigo-500/20 transition-colors border border-indigo-500/20"
          >
            <FileText className="w-3 h-3" />
            <span>[{number}]</span>
            <span className="max-w-[120px] truncate">{documentName}</span>
            {pageNumber != null && (
              <span className="text-indigo-400/60">p.{pageNumber}</span>
            )}
          </button>
        )}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="top"
          align={variant === "inline" ? "center" : "start"}
          sideOffset={8}
          collisionPadding={16}
          aria-label={`Source ${number}`}
          className="z-50 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-white/10 bg-zinc-900 shadow-xl p-4 outline-none animate-in fade-in slide-in-from-bottom-2 duration-200"
        >
          <CitationDetails citation={citation} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function CitationDetails({ citation }: { citation: CitationData }) {
  return (
    <>
      <div className="flex items-start justify-between mb-3">
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-zinc-100 truncate">
            {citation.documentName}
          </p>
          <div className="flex items-center gap-2 mt-1">
            {citation.pageNumber != null && (
              <span className="text-xs text-zinc-400">
                Page {citation.pageNumber}
              </span>
            )}
            <span className="text-xs text-zinc-400">
              Chunk #{citation.chunkIndex + 1}
            </span>
            <span className="text-xs text-indigo-400 font-medium">
              {Math.round(citation.score * 100)}% match
            </span>
          </div>
        </div>
        <Popover.Close
          aria-label="Close"
          className="text-zinc-500 hover:text-zinc-300 p-0.5"
        >
          <X className="w-3.5 h-3.5" />
        </Popover.Close>
      </div>
      <div className="rounded-lg bg-zinc-950/50 border border-white/5 p-3">
        <p className="text-xs text-zinc-400 leading-relaxed">
          {citation.contentPreview}
        </p>
      </div>
    </>
  );
}
