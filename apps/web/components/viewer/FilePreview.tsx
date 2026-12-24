"use client";

import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import axios from "axios";
import { Download, ExternalLink, RotateCw } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/Button";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { DOCX_MIME_TYPE } from "@/lib/fileTypes";
import type { FileAccess } from "@/lib/types";

// The server's URLs live for 5 minutes. Replacing them sooner keeps the links
// working for as long as the document is open.
const URL_REFRESH_MS = 4 * 60 * 1000;

/** The document or its link is gone, so trying again cannot help. */
function isGone(error: unknown): boolean {
  const status =
    error instanceof ApiError
      ? error.status
      : axios.isAxiosError(error)
        ? error.response?.status
        : undefined;
  return status === 404;
}

/** Phones and tablets show at most the first page of a PDF inside a page. */
function canShowPdf(): boolean {
  return (
    navigator.pdfViewerEnabled !== false &&
    !window.matchMedia("(pointer: coarse)").matches
  );
}

/**
 * Shows a stored file with the browser's own viewer, or says why it can't.
 * Opening it in a new tab and downloading it are always offered where they work.
 */
export function FilePreview({
  id,
  getFile,
  filename,
  page,
}: {
  /** Tells files apart: a document id or a sharing token. */
  id: string;
  getFile: (options: { download: boolean }) => Promise<FileAccess>;
  filename: string;
  page?: number | null;
}) {
  const [isDownloading, setIsDownloading] = useState(false);
  const [loadCount, setLoadCount] = useState(0);
  const { data, error, refetch, isFetching } = useQuery({
    queryKey: ["file", id],
    queryFn: () => getFile({ download: false }),
    staleTime: URL_REFRESH_MS,
    refetchInterval: ({ state }) =>
      isGone(state.error) ? false : URL_REFRESH_MS,
    gcTime: 0,
    retry: (failures, reason) => failures < 1 && !isGone(reason),
  });

  const reload = async () => {
    const result = await refetch();
    if (result.isSuccess) setLoadCount((count) => count + 1);
    else toast.error(getErrorMessage(result.error));
  };

  const download = async () => {
    setIsDownloading(true);
    try {
      const { url } = await getFile({ download: true });
      const link = document.createElement("a");
      link.href = url;
      link.rel = "noreferrer";
      link.click();
    } catch (reason) {
      toast.error(getErrorMessage(reason, `Couldn't download ${filename}.`));
    } finally {
      setIsDownloading(false);
    }
  };

  // A failed refresh leaves the open document alone, unless access has ended
  if (error && (!data || isGone(error))) {
    return (
      <Notice role="alert">
        <p>{getErrorMessage(error, "Couldn't load the document.")}</p>
        {!isGone(error) && (
          <Button size="sm" onClick={reload} disabled={isFetching}>
            Try again
          </Button>
        )}
      </Notice>
    );
  }
  if (!data) {
    return (
      <Notice role="status">
        <p className="animate-pulse">Loading document...</p>
      </Notice>
    );
  }

  const isPdf = data.mimeType === "application/pdf";
  const isText = data.mimeType === "text/plain";
  const url = isPdf && page ? `${data.url}#page=${page}` : data.url;

  const actions = (
    <>
      {(isPdf || isText) && (
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className={buttonVariants({ size: "sm" })}
        >
          <ExternalLink aria-hidden className="size-3.5" />
          Open in new tab
        </a>
      )}
      <Button size="sm" onClick={download} disabled={isDownloading}>
        <Download aria-hidden className="size-3.5" />
        Download
      </Button>
    </>
  );

  if (isText || (isPdf && canShowPdf())) {
    return (
      <div className="flex h-full min-h-0 flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {actions}
          <Button size="sm" onClick={reload} disabled={isFetching}>
            <RotateCw aria-hidden className="size-3.5" />
            Reload
          </Button>
        </div>
        <Frame
          // Another cited page of the same file has to load again to open there
          key={`${loadCount}:${page ?? ""}`}
          // Chrome's list of page thumbnails would take half of the width
          url={
            isPdf ? `${data.url}#${page ? `page=${page}&` : ""}navpanes=0` : url
          }
          title={filename}
          // Browsers refuse to show a PDF in a sandbox
          sandbox={isText ? "" : undefined}
        />
      </div>
    );
  }

  return (
    <Notice>
      <p>
        {isPdf
          ? "This device can't show PDFs inside the page. Open it in a new tab, or download it."
          : data.mimeType === DOCX_MIME_TYPE
            ? "Browsers can't show Word documents. Download it to read it."
            : "Browsers can't show this type of file. Download it to read it."}
      </p>
      {isPdf && !!page && <p>The passage is on page {page}.</p>}
      <div className="flex flex-wrap justify-center gap-2">{actions}</div>
    </Notice>
  );
}

/** Keeps its first URL: a newer one would send the reader back to the start. */
function Frame({
  url,
  title,
  sandbox,
}: {
  url: string;
  title: string;
  sandbox?: string;
}) {
  const [src] = useState(url);
  return (
    <iframe
      src={src}
      title={title}
      sandbox={sandbox}
      referrerPolicy="no-referrer"
      className="min-h-0 w-full flex-1 rounded border bg-white [color-scheme:light]"
    />
  );
}

function Notice({
  role,
  children,
}: {
  role?: "alert" | "status";
  children: React.ReactNode;
}) {
  return (
    <div
      role={role}
      className="flex h-full flex-col items-center justify-center gap-4 rounded border bg-background p-6 text-center text-sm text-muted-foreground"
    >
      {children}
    </div>
  );
}
