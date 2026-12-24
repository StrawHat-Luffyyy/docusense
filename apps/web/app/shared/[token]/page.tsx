"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Logo } from "@/components/ui/Logo";
import { FilePreview } from "@/components/viewer/FilePreview";
import { API_BASE_URL } from "@/lib/api/client";
import {
  ApiError,
  getErrorMessage,
  NETWORK_ERROR_MESSAGE,
  parseErrorBody,
} from "@/lib/api/errors";
import { STATUS_LABELS, STATUS_STYLES } from "@/lib/documentStatus";
import { fileTypeLabel } from "@/lib/fileTypes";
import { formatBytes, formatDateTime } from "@/lib/format";
import type { DocumentStatus, FileAccess } from "@/lib/types";

interface SharedDoc {
  filename: string;
  status: DocumentStatus;
  pageCount: number | null;
  chunkCount: number | null;
  sharedAt: string;
  sizeBytes: number;
  mimeType: string;
  createdAt: string;
  updatedAt: string;
  indexedAt: string | null;
  workspaceName: string;
  /** Older links only share the details above. */
  includesFile?: boolean;
}

/** Without apiClient: a visitor has no session, and must not need one. */
async function getShared<T>(token: string, path = ""): Promise<T> {
  const response = await fetch(
    `${API_BASE_URL}/api/public/documents/${encodeURIComponent(token)}${path}`,
    { cache: "no-store" },
  ).catch(() => {
    throw new ApiError(NETWORK_ERROR_MESSAGE);
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(
      parseErrorBody(body).message ?? "Could not load this document.",
      response.status,
    );
  }
  return body as T;
}

export default function SharedDocumentPage() {
  const params = useParams();
  const token = params.token as string;

  const [doc, setDoc] = useState<SharedDoc | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!token) return;

    const fetchDocument = async () => {
      try {
        const data = await getShared<{ document: SharedDoc }>(token);
        setDoc(data.document);
      } catch (err) {
        setError(
          err instanceof ApiError && err.status === 404
            ? "This link is not valid, or sharing was turned off."
            : getErrorMessage(err, "Could not load this document."),
        );
      } finally {
        setLoading(false);
      }
    };

    fetchDocument();
  }, [token]);

  if (loading) {
    return (
      <Shell>
        <p role="status" className="text-muted-foreground">
          Loading shared document...
        </p>
      </Shell>
    );
  }

  if (error || !doc) {
    return (
      <Shell>
        <div role="alert" className="max-w-md">
          <h1 className="text-2xl font-semibold tracking-tight">
            Can&apos;t open this document
          </h1>
          <p className="mt-2 text-muted-foreground">{error}</p>
        </div>
      </Shell>
    );
  }

  return (
    <Shell workspaceName={doc.workspaceName}>
      <h1 className="text-xl font-semibold tracking-tight break-words sm:text-2xl">
        {doc.filename}
      </h1>
      <p className="mt-1.5 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground">
        <span>{fileTypeLabel(doc.mimeType)}</span>
        {doc.pageCount != null && (
          <span>
            {doc.pageCount} {doc.pageCount === 1 ? "page" : "pages"}
          </span>
        )}
        <span>{formatBytes(doc.sizeBytes)}</span>
        <span>Shared {formatDateTime(doc.sharedAt)}</span>
        {doc.status !== "INDEXED" && (
          <span className={STATUS_STYLES[doc.status]}>
            {STATUS_LABELS[doc.status]}
          </span>
        )}
      </p>
      {doc.includesFile ? (
        <div className="mt-5 min-h-0 flex-1">
          <FilePreview
            id={token}
            filename={doc.filename}
            getFile={({ download }) =>
              getShared<FileAccess>(
                token,
                download ? "/file?download=1" : "/file",
              )
            }
          />
        </div>
      ) : (
        <p className="mt-6 max-w-prose">
          This link shares the details of the document, not the file itself.
        </p>
      )}
    </Shell>
  );
}

/** Fills the screen when it shows a file, so the file gets all the room. */
function Shell({
  workspaceName,
  children,
}: {
  workspaceName?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-dvh flex-col bg-background has-[iframe]:h-dvh">
      <header className="flex h-14 shrink-0 items-center justify-between gap-6 border-b px-4 sm:px-6">
        <Link href="/" className="rounded">
          <Logo />
        </Link>
        {workspaceName && (
          <p className="flex min-w-0 gap-1.5 text-sm text-muted-foreground">
            <span className="shrink-0">Shared by</span>
            <span className="truncate font-medium text-foreground">
              {workspaceName}
            </span>
          </p>
        )}
      </header>
      <main className="mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col px-4 py-6 sm:px-6">
        {children}
      </main>
    </div>
  );
}
