"use client";

import React, { useState } from "react";
import { X } from "lucide-react";
import { Dialog } from "radix-ui";

/**
 * Dialog shell: backdrop, focus trap, Escape and click outside to close, and
 * focus back where it was. Mount it to open it. The content must include a
 * <ModalTitle>, and may include a <ModalDescription>.
 */
export function Modal({
  onClose,
  className,
  children,
}: {
  onClose: () => void;
  className: string;
  children: React.ReactNode;
}) {
  const [opener] = useState(() => document.activeElement);

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 flex overflow-y-auto bg-black/55 p-4 animate-in fade-in duration-150">
          <Dialog.Content
            className={`relative m-auto w-full rounded border bg-card text-card-foreground outline-none ${className}`}
            onCloseAutoFocus={(event) => {
              // Radix only knows how to return focus to its own trigger
              event.preventDefault();
              if (opener instanceof HTMLElement) opener.focus();
            }}
          >
            {children}
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export const ModalTitle = Dialog.Title;
export const ModalDescription = Dialog.Description;
export const ModalClose = Dialog.Close;

/** The cross in the corner of a dialog. */
export function ModalCloseIcon() {
  return (
    <ModalClose
      aria-label="Close"
      className="-m-1.5 shrink-0 rounded p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
    >
      <X aria-hidden className="size-5" />
    </ModalClose>
  );
}
