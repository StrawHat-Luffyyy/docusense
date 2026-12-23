"use client";

import React from "react";
import { X } from "lucide-react";
import { Modal, ModalClose, ModalTitle } from "@/components/ui/Modal";
import { UploadDropzone } from "./UploadDropzone";

export function UploadModal({
  onClose,
  ...dropzone
}: { onClose: () => void } & React.ComponentProps<typeof UploadDropzone>) {
  return (
    <Modal onClose={onClose} className="max-w-lg pt-10">
      <ModalTitle className="sr-only">Upload a document</ModalTitle>
      <ModalClose
        aria-label="Close"
        className="absolute top-0 right-0 p-1 text-zinc-400 hover:text-white transition-colors"
      >
        <X className="w-5 h-5" />
      </ModalClose>
      <UploadDropzone {...dropzone} />
    </Modal>
  );
}
