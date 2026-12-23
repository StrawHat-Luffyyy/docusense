"use client";

import React from "react";
import { AlertTriangle } from "lucide-react";
import {
  Modal,
  ModalClose,
  ModalDescription,
  ModalTitle,
} from "@/components/ui/Modal";

interface ConfirmDialogProps {
  title: string;
  description: string;
  confirmLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  title,
  description,
  confirmLabel = "Delete",
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  return (
    <Modal
      onClose={onCancel}
      className="animate-modal-in bg-card border border-border rounded-2xl p-6 max-w-sm shadow-2xl"
    >
      <div className="flex items-center justify-center w-12 h-12 rounded-full bg-destructive/15 text-destructive mb-4 mx-auto">
        <AlertTriangle className="w-6 h-6" />
      </div>
      <ModalTitle className="text-base font-semibold text-foreground text-center mb-1">
        {title}
      </ModalTitle>
      <ModalDescription className="text-sm text-muted-foreground text-center mb-6 break-words">
        {description}
      </ModalDescription>
      <div className="flex gap-3">
        <ModalClose className="flex-1 py-2 rounded-xl border border-border text-sm font-medium hover:bg-background/60 transition-colors">
          Cancel
        </ModalClose>
        <button
          type="button"
          onClick={onConfirm}
          className="flex-1 py-2 rounded-xl text-sm font-medium bg-destructive text-white hover:bg-destructive/90 transition-colors"
        >
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}
