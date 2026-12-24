"use client";

import React from "react";
import { X } from "lucide-react";
import { Modal, ModalClose, ModalTitle } from "@/components/ui/Modal";
import {
  isTransferring,
  type useDocumentUpload,
} from "@/hooks/useDocumentUpload";
import { UploadDropzone } from "./UploadDropzone";
import { UploadList } from "./UploadList";

export function UploadModal({
  onClose,
  uploads,
  upload,
  ...actions
}: { onClose: () => void } & ReturnType<typeof useDocumentUpload>) {
  return (
    <Modal onClose={onClose} className="max-w-lg pt-10">
      <ModalTitle className="sr-only">Upload documents</ModalTitle>
      <ModalClose
        aria-label="Close"
        className="absolute top-0 right-0 p-1 text-zinc-400 hover:text-white transition-colors"
      >
        <X className="w-5 h-5" />
      </ModalClose>
      <UploadDropzone
        isCompact={uploads.length > 0}
        activeCount={uploads.filter(isTransferring).length}
        onUpload={upload}
      />
      {uploads.length > 0 && <UploadList uploads={uploads} {...actions} />}
    </Modal>
  );
}
