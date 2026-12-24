"use client";

import React from "react";
import { FileText, FileX } from "lucide-react";
import { HoverCard } from "radix-ui";
import { useDocumentViewer } from "@/components/viewer/DocumentViewer";
import type { Citation as CitationData } from "@/lib/types";

const INLINE =
  "relative -top-1.5 inline-flex items-center justify-center text-[9px] font-bold h-3.5 min-w-3.5 px-0.5 rounded border mx-0.5 select-none";
const BADGE =
  "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border";

interface CitationProps {
  citation: CitationData;
  number: number;
  variant: "inline" | "badge";
}

/**
 * A numbered source that opens its document at the cited page, with a preview
 * on hover and keyboard focus. `inline` is the small number inside the answer,
 * `badge` the labelled pill below it.
 */
export function Citation(props: CitationProps) {
  const { citation, number, variant } = props;
  const { documentName, pageNumber } = citation;
  const viewer = useDocumentViewer();

  if (citation.isDeleted) return <DeletedCitation {...props} />;

  const button = {
    type: "button" as const,
    "aria-haspopup": "dialog" as const,
    onClick: () =>
      viewer.open({
        documentId: citation.documentId,
        filename: documentName,
        page: pageNumber,
        passage: citation.contentPreview,
      }),
    // Focus that comes back after a mouse click should not pop up the preview
    onFocus: (event: React.FocusEvent) => {
      if (!event.currentTarget.matches(":focus-visible")) {
        event.preventDefault();
      }
    },
  };

  return (
    <HoverCard.Root openDelay={200} closeDelay={100}>
      <HoverCard.Trigger asChild>
        {variant === "inline" ? (
          <button
            {...button}
            aria-label={`Source ${number}: ${documentName}`}
            className={`${INLINE} bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-400 border-indigo-500/20 hover:border-indigo-500/40 transition-colors cursor-pointer`}
          >
            {number}
          </button>
        ) : (
          <button
            {...button}
            className={`${BADGE} bg-indigo-500/10 text-indigo-400 hover:bg-indigo-500/20 transition-colors border-indigo-500/20`}
          >
            <FileText className="w-3 h-3" />
            <span>[{number}]</span>
            <span className="max-w-[120px] truncate">{documentName}</span>
            {pageNumber != null && (
              <span className="text-indigo-300/80">p.{pageNumber}</span>
            )}
          </button>
        )}
      </HoverCard.Trigger>
      <HoverCard.Portal>
        <HoverCard.Content
          side="top"
          align={variant === "inline" ? "center" : "start"}
          sideOffset={8}
          collisionPadding={16}
          className="z-50 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-white/10 bg-zinc-900 shadow-xl p-4 outline-none animate-in fade-in slide-in-from-bottom-2 duration-200"
        >
          <CitationPreview citation={citation} />
        </HoverCard.Content>
      </HoverCard.Portal>
    </HoverCard.Root>
  );
}

/** A saved chat can cite a document that is gone. There is nothing to open. */
function DeletedCitation({ citation, number, variant }: CitationProps) {
  const text = `${citation.documentName} was deleted`;

  return variant === "inline" ? (
    <span
      title={text}
      className={`${INLINE} bg-zinc-800/60 text-zinc-500 border-white/5`}
    >
      {number}
      <span className="sr-only"> ({text})</span>
    </span>
  ) : (
    <span
      title={text}
      className={`${BADGE} bg-zinc-800/60 text-zinc-500 border-white/5`}
    >
      <FileX className="w-3 h-3" />
      <span>[{number}]</span>
      <span className="max-w-[120px] truncate line-through">
        {citation.documentName}
      </span>
      <span>Document deleted</span>
    </span>
  );
}

function CitationPreview({ citation }: { citation: CitationData }) {
  return (
    <>
      <p className="text-sm font-semibold text-zinc-100 truncate">
        {citation.documentName}
      </p>
      <div className="flex items-center gap-2 mt-1 mb-3">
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
      <div className="rounded-lg bg-zinc-950/50 border border-white/5 p-3">
        <p className="text-xs text-zinc-400 leading-relaxed">
          {citation.contentPreview}
        </p>
      </div>
    </>
  );
}
