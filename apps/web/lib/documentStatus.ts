import type { DocumentItem, DocumentStatus } from "@/lib/types";

export const STATUS_LABELS: Record<DocumentStatus, string> = {
  INDEXED: "Ready",
  PROCESSING: "Reading",
  PENDING: "Waiting for file",
  FAILED: "Failed",
  DELETED: "Deleted",
};

export const STATUS_STYLES: Record<DocumentStatus, string> = {
  INDEXED: "text-success",
  PROCESSING: "text-warning",
  PENDING: "text-muted-foreground",
  FAILED: "text-destructive",
  DELETED: "text-muted-foreground",
};

// An upload link lives for 10 minutes. A document still PENDING after that was
// abandoned and will never change, so there is nothing to wait for.
const PENDING_TIMEOUT_MS = 15 * 60 * 1000;

/** True while the server may still change the document's status by itself. */
export function isInProgress(doc: DocumentItem): boolean {
  if (doc.status === "PROCESSING") return true;
  return (
    doc.status === "PENDING" &&
    Date.now() - new Date(doc.createdAt).getTime() < PENDING_TIMEOUT_MS
  );
}

/** Why the document is stuck, or null when there is nothing to retry. */
export function getFailureReason(doc: DocumentItem): string | null {
  if (doc.status === "FAILED") {
    return doc.processingError || "This document could not be processed.";
  }
  if (doc.status === "PENDING" && !isInProgress(doc)) {
    return "The upload did not finish. Retry, or upload the file again.";
  }
  return null;
}
