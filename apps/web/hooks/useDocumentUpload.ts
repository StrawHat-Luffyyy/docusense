import { useCallback, useEffect, useRef, useState } from "react";
import axios from "axios";
import { toast } from "sonner";
import { getMimeType } from "@/components/documents/fileTypes";
import { useDocuments, useRefreshWorkspace } from "@/hooks/useWorkspace";
import { apiClient } from "@/lib/api/client";
import { getErrorMessage, parseErrorBody } from "@/lib/api/errors";

const MAX_PARALLEL = 3;
/** Upload links live for 10 minutes. Leave some time to start the transfer. */
const LINK_USABLE_MS = 9 * 60 * 1000;
const MAX_RATE_LIMIT_WAITS = 5;

type UploadState =
  | { phase: "queued" }
  | { phase: "uploading"; progress: number }
  /** The server asked us to slow down. Goes on by itself. */
  | { phase: "waiting"; seconds: number }
  /**
   * The server has the file. The document list says how it goes from here, but
   * only a list that was loaded after `since`.
   */
  | { phase: "processing"; documentId: string; since: number }
  | { phase: "failed"; error: string }
  | { phase: "cancelled" };

/** What the upload dialog shows for one file. */
export type UploadView = { id: number; filename: string } & (
  | Exclude<UploadState, { phase: "processing" }>
  | { phase: "processing"; isStatusUnknown: boolean }
  | { phase: "ready" }
);

/** What a retry needs to go on where the last try stopped. */
interface UploadJob {
  file: File;
  controller: AbortController;
  target?: { documentId: string; uploadUrl: string; usableUntil: number };
  isStored: boolean;
}

export const isTransferring = ({ phase }: UploadView) =>
  phase === "queued" || phase === "uploading" || phase === "waiting";

const isUnfinished = (upload: UploadView) =>
  isTransferring(upload) || upload.phase === "processing";

/**
 * Uploads documents, a few at a time, and follows each until it is searchable.
 * Keep this hook outside the dialog, so closing the dialog does not cancel
 * anything. Unmounting (for example on an organization switch) does.
 */
export function useDocumentUpload() {
  const [items, setItems] = useState<
    { id: number; filename: string; state: UploadState }[]
  >([]);
  const jobs = useRef(new Map<number, UploadJob>());
  const queue = useRef<number[]>([]);
  const running = useRef(0);
  const nextId = useRef(1);
  const documents = useDocuments();
  const refresh = useRefreshWorkspace();

  useEffect(() => {
    const { current: allJobs } = jobs;
    return () => {
      queue.current = [];
      allJobs.forEach((job) => job.controller.abort());
    };
  }, []);

  const setState = useCallback((id: number, state: UploadState) => {
    setItems((all) =>
      all.map((item) => (item.id === id ? { ...item, state } : item)),
    );
  }, []);

  const run = useCallback(
    async (id: number, job: UploadJob) => {
      const { signal } = job.controller;
      try {
        const documentId = await transfer(job, (state) => {
          if (!signal.aborted) setState(id, state);
        });
        if (signal.aborted) return;
        setState(id, { phase: "processing", documentId, since: Date.now() });
      } catch (error) {
        if (signal.aborted) return;
        const message = getErrorMessage(
          error,
          "The upload failed. Please try again.",
        );
        setState(id, { phase: "failed", error: message });
      }
      void refresh();
    },
    [refresh, setState],
  );

  /** Starts queued files while there is room. */
  const startNext = useCallback(() => {
    while (running.current < MAX_PARALLEL && queue.current.length > 0) {
      const id = queue.current.shift()!;
      running.current++;
      void run(id, jobs.current.get(id)!).finally(() => {
        running.current--;
        startNext();
      });
    }
  }, [run]);

  const upload = useCallback(
    (files: File[]) => {
      const added = files.map((file) => {
        const id = nextId.current++;
        const controller = new AbortController();
        jobs.current.set(id, { file, controller, isStored: false });
        queue.current.push(id);
        const state: UploadState = { phase: "queued" };
        return { id, filename: file.name, state };
      });
      setItems((all) => [...all, ...added]);
      startNext();
    },
    [startNext],
  );

  const cancel = useCallback(
    (id: number) => {
      queue.current = queue.current.filter((queued) => queued !== id);
      jobs.current.get(id)?.controller.abort();
      setState(id, { phase: "cancelled" });
    },
    [setState],
  );

  // Files whose result the user already got a message about
  const announced = useRef(new Set<number>());

  const retry = useCallback(
    (id: number) => {
      const job = jobs.current.get(id);
      if (!job) return;
      // A new object, because the cancelled try may still be winding down
      const controller = new AbortController();
      jobs.current.set(id, { ...job, controller });
      announced.current.delete(id);
      queue.current.push(id);
      setState(id, { phase: "queued" });
      startNext();
    },
    [setState, startNext],
  );

  const uploads = items.map(({ id, filename, state }): UploadView => ({
    id,
    filename,
    ...toView(state, documents),
  }));

  const clearFinished = () => {
    const kept = new Set(uploads.filter(isUnfinished).map(({ id }) => id));
    for (const id of jobs.current.keys()) {
      if (!kept.has(id)) jobs.current.delete(id);
    }
    setItems((all) => all.filter(({ id }) => kept.has(id)));
  };

  // The dialog may be closed by the time there is a result. One message for
  // everything that finished, not one per file.
  useEffect(() => {
    if (uploads.some(isUnfinished)) return;
    const news = uploads.filter(
      ({ id, phase }) =>
        (phase === "ready" || phase === "failed") && !announced.current.has(id),
    );
    if (news.length === 0) return;
    news.forEach(({ id }) => announced.current.add(id));

    const failed = news.filter((view) => view.phase === "failed");
    if (news.length === 1) {
      const [{ filename }] = news;
      if (failed.length === 0)
        toast.success(`${filename} is ready for questions.`);
      else toast.error(`${filename}: ${failed[0].error}`);
    } else if (failed.length === 0) {
      toast.success(`${news.length} files are ready for questions.`);
    } else {
      toast.error(
        `${failed.length} of ${news.length} files could not be added. Open the upload window to see why.`,
      );
    }
  });

  return { uploads, upload, cancel, retry, clearFinished };
}

/**
 * Brings one file to the server and starts its processing. Skips the steps an
 * earlier try has finished, so a retry does not leave a second document behind.
 * Returns the document's id.
 */
async function transfer(
  job: UploadJob,
  report: (state: UploadState) => void,
): Promise<string> {
  const { file, controller } = job;
  const { signal } = controller;
  const contentType = getMimeType(file);
  const slowDown = (seconds: number) => report({ phase: "waiting", seconds });
  const wasStored = job.isStored;

  if (!job.isStored) {
    report({ phase: "uploading", progress: 0 });
    if (!job.target || Date.now() > job.target.usableUntil) {
      const requestedAt = Date.now();
      const { data } = await respectRateLimit(signal, slowDown, () =>
        apiClient.post<{ uploadUrl: string; documentId: string }>(
          "/api/documents/upload/init",
          { filename: file.name, contentType, sizeBytes: file.size },
          { signal },
        ),
      );
      job.target = { ...data, usableUntil: requestedAt + LINK_USABLE_MS };
      report({ phase: "uploading", progress: 0 });
    }
    try {
      // Straight to storage, without our token
      await axios.put(job.target.uploadUrl, file, {
        signal,
        headers: { "Content-Type": contentType },
        onUploadProgress: ({ loaded, total }) => {
          if (!total) return;
          const progress = Math.round((loaded * 100) / total);
          report({ phase: "uploading", progress });
        },
      });
    } catch (error) {
      // Storage refused the link, so the next try needs a new one
      if (axios.isAxiosError(error) && error.response) job.target = undefined;
      throw error;
    }
    job.isStored = true;
  }

  const { documentId } = job.target!;
  const starting = {
    phase: "processing",
    documentId,
    since: Infinity,
  } as const;
  report(starting);
  try {
    await respectRateLimit(signal, slowDown, () => {
      report(starting);
      return apiClient.post(
        `/api/documents/${documentId}/process`,
        {},
        { signal },
      );
    });
  } catch (error) {
    switch (getErrorCode(error)) {
      case "ALREADY_PROCESSED": // for example by the retry button on its card
        return documentId;
      case "FILE_MISSING":
      case "FILE_SIZE_MISMATCH":
        job.isStored = false;
        break;
      case "NOT_FOUND": // deleted in the meantime
        job.isStored = false;
        job.target = undefined;
        if (wasStored) return transfer(job, report);
    }
    throw error;
  }
  return documentId;
}

const getErrorCode = (error: unknown) =>
  axios.isAxiosError(error)
    ? parseErrorBody(error.response?.data).code
    : undefined;

/** Seconds the server asks us to wait, or null when it did not ask. */
function getRetryAfter(error: unknown): number | null {
  if (!axios.isAxiosError(error) || error.response?.status !== 429) return null;
  // Waiting does not help until next month
  if (getErrorCode(error) === "DOCUMENT_LIMIT") return null;
  // The body has the same number as the Retry-After header, which browsers hide
  // from pages on another origin
  const { retryAfter } = (error.response.data ?? {}) as {
    retryAfter?: unknown;
  };
  const seconds = Number(retryAfter ?? error.response.headers["retry-after"]);
  return seconds > 0 ? seconds : 10;
}

/** Sends a request again after a 429, once the server allows it. */
async function respectRateLimit<T>(
  signal: AbortSignal,
  onWait: (seconds: number) => void,
  send: () => Promise<T>,
): Promise<T> {
  for (let waits = 0; ; waits++) {
    try {
      return await send();
    } catch (error) {
      const seconds = getRetryAfter(error);
      if (seconds === null || waits === MAX_RATE_LIMIT_WAITS) throw error;
      onWait(seconds);
      await sleep(seconds * 1000, signal);
    }
  }
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(signal.reason);
    });
  });
}

function toView(
  state: UploadState,
  documents: Pick<
    ReturnType<typeof useDocuments>,
    "data" | "dataUpdatedAt" | "isError"
  >,
) {
  if (state.phase !== "processing") return state;
  const { documentId, since } = state;
  const { phase } = state;
  if (documents.dataUpdatedAt < since) {
    return { phase, isStatusUnknown: documents.isError };
  }
  const doc = documents.data?.find((d) => d.id === documentId);
  if (!doc) {
    return { phase: "failed", error: "This document was deleted." } as const;
  }
  if (doc.status === "INDEXED") return { phase: "ready" } as const;
  if (doc.status === "FAILED") {
    return {
      phase: "failed",
      error: doc.processingError || "This document could not be processed.",
    } as const;
  }
  return { phase, isStatusUnknown: documents.isError };
}
