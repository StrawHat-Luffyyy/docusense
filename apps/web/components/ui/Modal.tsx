"use client";

import React, { useState } from "react";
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
        {/* The dashboard is dark in both themes, and this renders outside it */}
        <Dialog.Overlay className="dark [color-scheme:dark] fixed inset-0 z-50 flex overflow-y-auto bg-black/60 p-4 backdrop-blur-sm">
          <Dialog.Content
            className={`relative m-auto w-full outline-none ${className}`}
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
