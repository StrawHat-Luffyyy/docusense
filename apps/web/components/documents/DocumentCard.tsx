import React from "react";
import { Loader2, RotateCw, Trash2 } from "lucide-react";
import { fileTypeLabel } from "@/components/documents/fileTypes";
import { textButtonClass } from "@/components/ui/Button";
import { useDocumentViewer } from "@/components/viewer/DocumentViewer";
import {
  getFailureReason,
  STATUS_LABELS,
  STATUS_STYLES,
} from "@/lib/documentStatus";
import { formatBytes, getRelativeTime } from "@/lib/format";
import type { DocumentItem } from "@/lib/types";

export interface DocumentActions {
  /** Only admins may share and delete. */
  canManage: boolean;
  deletingIds: string[];
  retryingIds: string[];
  onShare: (doc: DocumentItem) => void;
  onDelete: (doc: DocumentItem) => void;
  onRetry: (doc: DocumentItem) => void;
}

/** One row of the library. */
export function DocumentCard({
  doc,
  canManage,
  deletingIds,
  retryingIds,
  onShare,
  onDelete,
  onRetry,
}: { doc: DocumentItem } & DocumentActions) {
  const isDeleting = deletingIds.includes(doc.id);
  const isRetrying = retryingIds.includes(doc.id);
  const failureReason = getFailureReason(doc);
  const typeLabel = fileTypeLabel(doc.mimeType);
  const viewer = useDocumentViewer();

  return (
    <li className="group px-4 py-3 transition-colors hover:bg-muted/50">
      <div className="flex items-baseline gap-3">
        <p
          className="min-w-0 flex-1 truncate text-sm font-medium"
          title={doc.filename}
        >
          {doc.status === "PENDING" ? (
            doc.filename // there is no file to open yet
          ) : (
            <button
              type="button"
              onClick={() =>
                viewer.open({ documentId: doc.id, filename: doc.filename })
              }
              aria-label={`Open ${doc.filename}`}
              className="max-w-full truncate align-bottom underline decoration-transparent underline-offset-4 transition-colors hover:decoration-foreground"
            >
              {doc.filename}
            </button>
          )}
        </p>
        <span
          className={`shrink-0 text-xs font-medium ${STATUS_STYLES[doc.status]}`}
        >
          {STATUS_LABELS[doc.status]}
        </span>
      </div>

      <div className="mt-1 flex h-6 items-center gap-3 text-xs text-muted-foreground">
        {typeLabel && <span>{typeLabel}</span>}
        {!!doc.pageCount && (
          <span>
            {doc.pageCount} {doc.pageCount === 1 ? "page" : "pages"}
          </span>
        )}
        {!!doc.sizeBytes && <span>{formatBytes(doc.sizeBytes)}</span>}

        <div className="relative ml-auto flex items-center">
          <span
            className={
              canManage && !isDeleting
                ? "transition-opacity [@media(hover:hover)]:group-focus-within:opacity-0 [@media(hover:hover)]:group-hover:opacity-0 [@media(hover:none)]:hidden"
                : isDeleting
                  ? "invisible"
                  : ""
            }
          >
            {getRelativeTime(doc.createdAt)}
          </span>

          {canManage && (
            // Hidden until hover only where hovering exists, so touch always
            // shows them, and shown again when the keyboard reaches them
            <div
              className={`right-0 flex items-center gap-3 transition-opacity [@media(hover:hover)]:absolute group-focus-within:opacity-100 group-hover:opacity-100 ${
                isDeleting ? "" : "[@media(hover:hover)]:opacity-0"
              }`}
            >
              <button
                type="button"
                onClick={() => onShare(doc)}
                aria-label={`Share ${doc.filename}`}
                className={textButtonClass}
              >
                Share
              </button>
              <button
                type="button"
                onClick={() => onDelete(doc)}
                disabled={isDeleting}
                aria-label={`Delete ${doc.filename}`}
                title="Delete document"
                className="-m-1 rounded p-1 transition-colors hover:text-destructive"
              >
                {isDeleting ? (
                  <Loader2 aria-hidden className="size-4 animate-spin" />
                ) : (
                  <Trash2 aria-hidden className="size-4" />
                )}
              </button>
            </div>
          )}
        </div>
      </div>

      {failureReason && (
        <div className="mt-1.5 text-xs">
          <p
            className={`break-words ${doc.status === "FAILED" ? "text-destructive" : "text-muted-foreground"}`}
          >
            {failureReason}
          </p>
          <button
            type="button"
            onClick={() => onRetry(doc)}
            disabled={isRetrying}
            aria-label={`Retry ${doc.filename}`}
            className={`mt-1.5 inline-flex items-center gap-1.5 ${textButtonClass}`}
          >
            <RotateCw
              aria-hidden
              className={`size-3 ${isRetrying ? "animate-spin" : ""}`}
            />
            {isRetrying ? "Retrying..." : "Retry"}
          </button>
        </div>
      )}
    </li>
  );
}
