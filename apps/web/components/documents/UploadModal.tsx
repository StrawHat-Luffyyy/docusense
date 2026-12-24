"use client";

import React from "react";
import { Modal, ModalCloseIcon, ModalTitle } from "@/components/ui/Modal";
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
    <Modal onClose={onClose} className="max-w-lg p-5">
      <div className="mb-4 flex items-center justify-between">
        <ModalTitle className="text-lg font-semibold tracking-tight">
          Upload documents
        </ModalTitle>
        <ModalCloseIcon />
      </div>
      <UploadDropzone
        isCompact={uploads.length > 0}
        activeCount={uploads.filter(isTransferring).length}
        onUpload={upload}
      />
      {uploads.length > 0 && <UploadList uploads={uploads} {...actions} />}
    </Modal>
  );
}
