"use client";

import React, { useRef, useState } from "react";
import { HoverCard } from "radix-ui";
import {
  citationNumberClass,
  citationShapeClass,
  Mark,
} from "@/components/ui/Mark";
import { useDocumentViewer } from "@/components/viewer/DocumentViewer";
import type { Citation as CitationData } from "@/lib/types";

const deletedNumberClass = `${citationShapeClass} bg-muted text-muted-foreground`;

interface CitationProps {
  citation: CitationData;
  number: number;
  variant: "inline" | "row";
}

/**
 * A numbered source that opens its document at the cited page, with a preview
 * on hover and keyboard focus. `inline` is the number inside the answer, `row`
 * the line with the file name in the list below it.
 */
export function Citation(props: CitationProps) {
  const { citation, number, variant } = props;
  const { documentName, pageNumber } = citation;
  const viewer = useDocumentViewer();
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  // Radix can still open the preview after the click, when hover and focus each
  // started its timer. It would cover the document and take its first Escape.
  const wasClicked = useRef(false);

  if (citation.isDeleted) return <DeletedCitation {...props} />;

  const button = {
    type: "button" as const,
    "aria-haspopup": "dialog" as const,
    onClick: () => {
      wasClicked.current = true;
      setIsPreviewOpen(false);
      viewer.open({
        documentId: citation.documentId,
        filename: documentName,
        page: pageNumber,
        passage: citation.contentPreview,
      });
    },
    onPointerEnter: () => {
      wasClicked.current = false;
    },
    // Focus that comes back after a mouse click should not pop up the preview
    onFocus: (event: React.FocusEvent) => {
      wasClicked.current = false;
      if (!event.currentTarget.matches(":focus-visible")) {
        event.preventDefault();
      }
    },
  };

  return (
    <HoverCard.Root
      open={isPreviewOpen}
      onOpenChange={(open) => setIsPreviewOpen(open && !wasClicked.current)}
      openDelay={200}
      closeDelay={100}
    >
      <HoverCard.Trigger asChild>
        {variant === "inline" ? (
          <button
            {...button}
            aria-label={`Source ${number}: ${documentName}`}
            className={`${citationNumberClass} mx-0.5 select-none transition-colors hover:bg-foreground hover:text-background`}
          >
            {number}
          </button>
        ) : (
          <button
            {...button}
            className="group flex w-full items-center gap-3 py-2 text-left text-sm"
          >
            <span className={citationNumberClass}>{number}</span>
            <span className="min-w-0 truncate underline decoration-transparent underline-offset-4 transition-colors group-hover:decoration-foreground">
              {documentName}
            </span>
            {pageNumber != null && (
              <span className="ml-auto shrink-0 font-mono text-xs text-muted-foreground">
                page {pageNumber}
              </span>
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
          className="z-50 w-88 max-w-[calc(100vw-2rem)] rounded border border-input bg-popover p-4 text-popover-foreground outline-none animate-in fade-in duration-150"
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
    <span title={text} className={`${deletedNumberClass} mx-0.5 select-none`}>
      {number}
      <span className="sr-only"> ({text})</span>
    </span>
  ) : (
    <span
      title={text}
      className="flex items-center gap-3 py-2 text-sm text-muted-foreground"
    >
      <span className={deletedNumberClass}>{number}</span>
      <span className="min-w-0 truncate line-through">
        {citation.documentName}
      </span>
      <span className="ml-auto shrink-0 text-xs">Document deleted</span>
    </span>
  );
}

function CitationPreview({ citation }: { citation: CitationData }) {
  return (
    <>
      <p className="truncate text-sm font-semibold">{citation.documentName}</p>
      <p className="mt-0.5 mb-3 flex gap-3 font-mono text-xs text-muted-foreground">
        {citation.pageNumber != null && <span>Page {citation.pageNumber}</span>}
        <span>{Math.round(citation.score * 100)}% match</span>
      </p>
      <p className="text-sm leading-relaxed break-words">
        <Mark>{citation.contentPreview}</Mark>
      </p>
    </>
  );
}
