"use client";

import React from "react";
import { Button, buttonVariants } from "@/components/ui/Button";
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
    <Modal onClose={onCancel} className="max-w-sm p-5">
      <ModalTitle className="text-lg font-semibold tracking-tight">
        {title}
      </ModalTitle>
      <ModalDescription className="mt-2 text-sm break-words text-muted-foreground">
        {description}
      </ModalDescription>
      <div className="mt-6 flex justify-end gap-2">
        <ModalClose className={buttonVariants({ variant: "secondary" })}>
          Cancel
        </ModalClose>
        <Button variant="danger" onClick={onConfirm}>
          {confirmLabel}
        </Button>
      </div>
    </Modal>
  );
}
