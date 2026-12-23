import type { DocumentItem, DocumentStatus } from "@/lib/types";

export const STATUS_STYLES: Record<DocumentStatus, string> = {
  INDEXED: "bg-success/15 text-success",
  PROCESSING: "bg-warning/15 text-warning",
  PENDING: "bg-muted text-muted-foreground",
  FAILED: "bg-destructive/15 text-destructive",
  DELETED: "bg-muted text-muted-foreground",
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
