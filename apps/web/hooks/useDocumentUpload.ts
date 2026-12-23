import { useCallback, useEffect, useRef, useState } from "react";
import axios from "axios";
import { toast } from "sonner";
import { apiClient } from "@/lib/api/client";
import { getErrorMessage } from "@/lib/api/errors";
import { useDocuments, useRefreshWorkspace } from "@/hooks/useWorkspace";

type UploadState =
  | { phase: "idle" }
  | { phase: "uploading"; filename: string; progress: number }
  /** The server has the file. The document list says how it goes from here. */
  | {
      phase: "processing";
      filename: string;
      documentId: string;
      startedAt: number;
    }
  | { phase: "failed"; filename: string; error: string };

/** What the upload dialog shows. */
export type UploadView =
  | Exclude<UploadState, { phase: "processing" }>
  | { phase: "processing"; filename: string; isStatusUnknown: boolean }
  | { phase: "ready"; filename: string };

/**
 * Uploads one document and follows it until it is searchable. Keep this hook
 * outside the dialog, so closing the dialog does not cancel the upload.
 * Unmounting (for example on an organization switch) does.
 */
export function useDocumentUpload() {
  const [state, setState] = useState<UploadState>({ phase: "idle" });
  const controllerRef = useRef<AbortController | null>(null);
  const documents = useDocuments();
  const refresh = useRefreshWorkspace();

  useEffect(() => () => controllerRef.current?.abort(), []);

  const upload = useCallback(
    async (file: File) => {
      const controller = new AbortController();
      controllerRef.current = controller;
      const { signal } = controller;
      const filename = file.name;
      // Some systems report no type for a file picked by its extension
      const contentType = file.type || "application/pdf";

      setState({ phase: "uploading", filename, progress: 0 });
      try {
        const init = await apiClient.post<{
          uploadUrl: string;
          documentId: string;
        }>(
          "/api/documents/upload/init",
          { filename, contentType, sizeBytes: file.size },
          { signal },
        );
        const { uploadUrl, documentId } = init.data;

        // Straight to storage, without our token
        await axios.put(uploadUrl, file, {
          signal,
          headers: { "Content-Type": contentType },
          onUploadProgress: ({ loaded, total }) => {
            if (!total) return;
            const progress = Math.round((loaded * 100) / total);
            setState({ phase: "uploading", filename, progress });
          },
        });

        await apiClient.post(
          `/api/documents/${documentId}/process`,
          {},
          { signal },
        );
        await refresh();
        if (signal.aborted) return;
        setState({
          phase: "processing",
          filename,
          documentId,
          startedAt: Date.now(),
        });
      } catch (error) {
        if (signal.aborted) return;
        const message = getErrorMessage(
          error,
          "The upload failed. Please try again.",
        );
        setState({ phase: "failed", filename, error: message });
        void refresh();
      }
    },
    [refresh],
  );

  const reset = useCallback(() => setState({ phase: "idle" }), []);

  const view = toView(state, documents);

  // The dialog may be closed by the time there is a result
  const { phase } = view;
  const filename = "filename" in view ? view.filename : "";
  const error = view.phase === "failed" ? view.error : "";
  useEffect(() => {
    if (phase === "ready") toast.success(`${filename} is ready for questions.`);
    if (phase === "failed") toast.error(`${filename}: ${error}`);
  }, [phase, filename, error]);

  return { view, upload, reset };
}

function toView(
  state: UploadState,
  documents: Pick<
    ReturnType<typeof useDocuments>,
    "data" | "dataUpdatedAt" | "isError"
  >,
): UploadView {
  if (state.phase !== "processing") return state;
  const { filename, documentId, startedAt } = state;
  const doc = documents.data?.find((d) => d.id === documentId);

  if (doc?.status === "INDEXED") return { phase: "ready", filename };
  if (doc?.status === "FAILED") {
    return {
      phase: "failed",
      filename,
      error: doc.processingError || "This document could not be processed.",
    };
  }
  if (!doc && documents.dataUpdatedAt > startedAt) {
    return { phase: "failed", filename, error: "This document was deleted." };
  }
  return { phase: "processing", filename, isStatusUnknown: documents.isError };
}
