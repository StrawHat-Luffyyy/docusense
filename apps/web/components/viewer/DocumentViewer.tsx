"use client";

import React, { createContext, useContext, useMemo, useState } from "react";
import { X } from "lucide-react";
import { Modal, ModalClose, ModalTitle } from "@/components/ui/Modal";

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
  target,
  onClose,
}: {
  target: ViewerTarget;
  onClose: () => void;
}) {
  return (
    <Modal
      onClose={onClose}
      className="bg-card border border-border rounded-2xl p-6 max-w-md shadow-2xl text-foreground animate-modal-in"
    >
      <div className="flex justify-between items-center gap-4">
        <ModalTitle className="min-w-0 truncate text-base font-semibold">
          {target.filename}
        </ModalTitle>
        <ModalClose
          aria-label="Close"
          className="text-muted-foreground hover:text-foreground rounded-lg p-1 hover:bg-muted/80 transition-colors"
        >
          <X className="w-4 h-4" />
        </ModalClose>
      </div>
      {target.passage && <p className="mt-4 text-sm">{target.passage}</p>}
    </Modal>
  );
}
