import React from "react";
import {
  Clock,
  FileText,
  HardDrive,
  Layers,
  Loader2,
  RotateCw,
  Trash2,
} from "lucide-react";
import { fileTypeLabel } from "@/components/documents/fileTypes";
import { useDocumentViewer } from "@/components/viewer/DocumentViewer";
import { getFailureReason, STATUS_STYLES } from "@/lib/documentStatus";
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
    <li className="group rounded-xl border border-white/5 bg-zinc-900/40 hover:bg-zinc-800/80 hover:border-indigo-500/30 transition-all p-3">
      <p
        className="text-sm font-medium truncate mb-1.5 text-zinc-200"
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
            className="max-w-full truncate align-bottom hover:text-indigo-300 transition-colors"
          >
            {doc.filename}
          </button>
        )}
      </p>

      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mb-3 text-[10px] text-zinc-500 font-medium">
        {typeLabel && <span>{typeLabel}</span>}
        {!!doc.sizeBytes && (
          <span className="flex items-center gap-0.5">
            <HardDrive className="w-2.5 h-2.5" />
            {formatBytes(doc.sizeBytes)}
          </span>
        )}
        {!!doc.pageCount && (
          <span className="flex items-center gap-0.5">
            <FileText className="w-2.5 h-2.5" />
            {doc.pageCount}p
          </span>
        )}
        {!!doc.chunkCount && (
          <span className="flex items-center gap-0.5">
            <Layers className="w-2.5 h-2.5" />
            {doc.chunkCount} {doc.chunkCount === 1 ? "chunk" : "chunks"}
          </span>
        )}
        <span className="flex items-center gap-0.5 ml-auto">
          <Clock className="w-2.5 h-2.5" />
          {getRelativeTime(doc.createdAt)}
        </span>
      </div>

      {failureReason && (
        <div className="mb-3 text-xs">
          <p
            className={`break-words ${doc.status === "FAILED" ? "text-red-400" : "text-zinc-400"}`}
          >
            {failureReason}
          </p>
          <button
            type="button"
            onClick={() => onRetry(doc)}
            disabled={isRetrying}
            aria-label={`Retry ${doc.filename}`}
            className="mt-1.5 inline-flex items-center gap-1 font-medium text-indigo-400 hover:text-indigo-300 disabled:opacity-60"
          >
            <RotateCw
              className={`w-3 h-3 ${isRetrying ? "animate-spin" : ""}`}
            />
            {isRetrying ? "Retrying..." : "Retry"}
          </button>
        </div>
      )}

      <div className="flex items-center justify-between">
        <span
          className={`inline-flex items-center gap-1.5 text-[10px] uppercase tracking-wide font-semibold px-2 py-1 rounded-full ${STATUS_STYLES[doc.status]}`}
        >
          {doc.status === "PROCESSING" && (
            <span className="h-1.5 w-1.5 rounded-full bg-warning animate-pulse" />
          )}
          {doc.status}
        </span>

        {canManage && (
          // Hidden until hover only where hovering exists, so touch always
          // shows them, and shown again when the keyboard reaches them
          <div
            className={`flex items-center gap-3 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 ${
              isDeleting ? "" : "[@media(hover:hover)]:opacity-0"
            }`}
          >
            <button
              type="button"
              onClick={() => onShare(doc)}
              aria-label={`Share ${doc.filename}`}
              className="text-xs font-medium text-indigo-400 hover:text-indigo-300"
            >
              Share
            </button>
            <button
              type="button"
              onClick={() => onDelete(doc)}
              disabled={isDeleting}
              aria-label={`Delete ${doc.filename}`}
              title="Delete document"
              className="p-1 -m-1 text-zinc-500 hover:text-red-400 transition-colors"
            >
              {isDeleting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Trash2 className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        )}
      </div>
    </li>
  );
}
