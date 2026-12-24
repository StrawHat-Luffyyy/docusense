"use client";

import React, {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Mark } from "@/components/ui/Mark";
import {
  Modal,
  ModalCloseIcon,
  ModalDescription,
  ModalTitle,
} from "@/components/ui/Modal";
import { FilePreview } from "@/components/viewer/FilePreview";
import { useMediaQuery } from "@/hooks/useMediaQuery";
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

/** From here on the document fits next to the answer. */
const BESIDE_QUERY = "(min-width: 1280px)";

/**
 * Holds the one document viewer that everything inside can open. On a wide
 * screen it is a column after the children, so put this in a flex row.
 */
export function DocumentViewerProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [target, setTarget] = useState<ViewerTarget | null>(null);
  const isBeside = useMediaQuery(BESIDE_QUERY);
  const api = useMemo(() => ({ open: setTarget }), []);
  const Viewer = isBeside ? ViewerColumn : ViewerDialog;

  return (
    <ViewerContext.Provider value={api}>
      {children}
      {target && <Viewer target={target} onClose={() => setTarget(null)} />}
    </ViewerContext.Provider>
  );
}

interface ViewerProps {
  target: ViewerTarget;
  onClose: () => void;
}

function ViewerDialog({ target, onClose }: ViewerProps) {
  return (
    <Modal
      onClose={onClose}
      className="flex h-[calc(100dvh-2rem)] min-h-96 max-w-5xl flex-col gap-3 p-4 sm:p-5"
    >
      <div className="flex items-center justify-between gap-4">
        <ModalTitle
          className="min-w-0 truncate font-semibold"
          title={target.filename}
        >
          {target.filename}
        </ModalTitle>
        <ModalCloseIcon />
      </div>
      {target.passage ? (
        <Passage page={target.page}>
          <ModalDescription asChild>
            <span>{target.passage}</span>
          </ModalDescription>
        </Passage>
      ) : (
        <ModalDescription className="sr-only">
          The document, with buttons to download it.
        </ModalDescription>
      )}
      <TargetPreview target={target} />
    </Modal>
  );
}

function ViewerColumn({ target, onClose }: ViewerProps) {
  const closeButton = useRef<HTMLButtonElement>(null);
  const opener = useRef<Element | null>(null);

  // Every source that is opened takes the focus here, and gets it back
  useEffect(() => {
    if (document.activeElement !== closeButton.current) {
      opener.current = document.activeElement;
    }
    closeButton.current?.focus({ preventScroll: true });
  }, [target]);

  const close = () => {
    onClose();
    if (opener.current instanceof HTMLElement) opener.current.focus();
  };

  return (
    <section
      aria-label={target.filename}
      onKeyDown={(event) => {
        if (event.key === "Escape") close();
      }}
      className="flex w-[44%] max-w-3xl shrink-0 flex-col gap-3 border-l bg-card p-4 animate-in fade-in duration-150"
    >
      <div className="flex items-center justify-between gap-4">
        <h2 className="min-w-0 truncate font-semibold" title={target.filename}>
          {target.filename}
        </h2>
        <Button
          ref={closeButton}
          variant="ghost"
          size="icon"
          onClick={close}
          aria-label="Close"
          className="-m-1.5"
        >
          <X aria-hidden className="size-5" />
        </Button>
      </div>
      {target.passage && <Passage page={target.page}>{target.passage}</Passage>}
      <TargetPreview target={target} />
    </section>
  );
}

function Passage({
  page,
  children,
}: {
  page?: number | null;
  children: React.ReactNode;
}) {
  return (
    <div className="max-h-44 shrink-0 overflow-y-auto border-y py-3">
      <p className="text-xs text-muted-foreground">
        Cited passage{page != null && `, page ${page}`}
      </p>
      <p className="mt-1.5 text-sm leading-relaxed break-words">
        <Mark>{children}</Mark>
      </p>
    </div>
  );
}

function TargetPreview({
  target: { documentId, filename, page },
}: {
  target: ViewerTarget;
}) {
  return (
    <div className="min-h-0 flex-1">
      <FilePreview
        key={documentId}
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
  );
}
