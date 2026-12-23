"use client";

import React, { createContext, useContext, useMemo, useState } from "react";
import { X } from "lucide-react";
import {
  Modal,
  ModalClose,
  ModalDescription,
  ModalTitle,
} from "@/components/ui/Modal";
import { FilePreview } from "@/components/viewer/FilePreview";
import { apiClient } from "@/lib/api/client";
import type { FileAccess } from "@/lib/types";

export interface ViewerTarget {
  documentId: string;
  filename: string;
  /** Page to open at. Only PDFs have pages. */
  page?: number | null;
  /** Cited text, shown with the document. */
  passage?: string;
}

interface DocumentViewerApi {
  open: (target: ViewerTarget) => void;
}

const ViewerContext = createContext<DocumentViewerApi>({
  open() {
    throw new Error("useDocumentViewer needs a <DocumentViewerProvider>");
  },
});

export const useDocumentViewer = () => useContext(ViewerContext);

/** Holds the one document viewer that everything inside can open. */
export function DocumentViewerProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [target, setTarget] = useState<ViewerTarget | null>(null);
  const api = useMemo(() => ({ open: setTarget }), []);

  return (
    <ViewerContext.Provider value={api}>
      {children}
      {target && (
        <DocumentViewer target={target} onClose={() => setTarget(null)} />
      )}
    </ViewerContext.Provider>
  );
}

function DocumentViewer({
  target: { documentId, filename, page, passage },
  onClose,
}: {
  target: ViewerTarget;
  onClose: () => void;
}) {
  return (
    <Modal
      onClose={onClose}
      className="flex h-[calc(100dvh-2rem)] min-h-96 max-w-5xl flex-col gap-3 rounded-2xl border border-border bg-card p-4 text-foreground shadow-2xl animate-modal-in sm:p-5"
    >
      <div className="flex items-center justify-between gap-4">
        <ModalTitle
          className="min-w-0 truncate text-base font-semibold"
          title={filename}
        >
          {filename}
        </ModalTitle>
        <ModalClose
          aria-label="Close"
          className="shrink-0 text-muted-foreground hover:text-foreground rounded-lg p-1 hover:bg-muted/80 transition-colors"
        >
          <X className="w-4 h-4" />
        </ModalClose>
      </div>

      {passage ? (
        <div className="max-h-40 shrink-0 overflow-y-auto rounded-lg border-l-2 border-primary bg-muted/30 px-3 py-2">
          <p className="text-xs font-semibold text-muted-foreground">
            Cited passage{page != null && `, page ${page}`}
          </p>
          <ModalDescription className="mt-1 whitespace-pre-wrap break-words text-sm">
            {passage}
          </ModalDescription>
        </div>
      ) : (
        <ModalDescription className="sr-only">
          The document, with buttons to download it.
        </ModalDescription>
      )}

      <div className="min-h-0 flex-1">
        <FilePreview
          id={documentId}
          filename={filename}
          page={page}
          getFile={async ({ download }) => {
            const response = await apiClient.get<FileAccess>(
              `/api/documents/${documentId}/file`,
              { params: download ? { download: 1 } : undefined },
            );
            return response.data;
          }}
        />
      </div>
    </Modal>
  );
}
