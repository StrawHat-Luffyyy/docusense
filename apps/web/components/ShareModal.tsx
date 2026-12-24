"use client";

import React, { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/Button";
import {
  Modal,
  ModalCloseIcon,
  ModalDescription,
  ModalTitle,
} from "@/components/ui/Modal";
import { apiClient } from "@/lib/api/client";
import { getErrorMessage } from "@/lib/api/errors";
import type { DocumentItem } from "@/lib/types";

type ShareState = Pick<
  DocumentItem,
  "isPublic" | "sharingToken" | "shareIncludesFile"
>;

interface ShareModalProps {
  document: Pick<DocumentItem, "id" | "filename"> & ShareState;
  onClose: () => void;
  onShareChange: (share: ShareState) => void;
}

export default function ShareModal({
  document: doc,
  onClose,
  onShareChange,
}: ShareModalProps) {
  const [{ isPublic, sharingToken, shareIncludesFile }, setShare] =
    useState<ShareState>(doc);
  const [isLoading, setIsLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  const shareUrl = `${window.location.origin}/shared/${sharingToken}`;

  /** Turning it on also shares the file, for a link that only showed details. */
  const setSharing = async (turnOn: boolean) => {
    setIsLoading(true);
    try {
      const response = await apiClient.patch<{ document: ShareState }>(
        `/api/documents/${doc.id}/share`,
        { isPublic: turnOn },
      );
      const share = {
        isPublic: response.data.document.isPublic,
        sharingToken: response.data.document.sharingToken,
        shareIncludesFile: response.data.document.shareIncludesFile,
      };
      setShare(share);
      onShareChange(share);
      toast.success(
        share.isPublic
          ? "Anyone with the link can now open the document."
          : "Link sharing is off. The old link no longer works.",
      );
    } catch (error) {
      toast.error(
        getErrorMessage(error, "Failed to update sharing. Please try again."),
      );
    } finally {
      setIsLoading(false);
    }
  };

  const copyToClipboard = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Blocked by the browser, or the page is not served over HTTPS
      toast.error("Couldn't copy the link. Select it and copy it yourself.");
    }
  };

  return (
    <Modal onClose={onClose} className="max-w-md p-5">
      <div className="flex items-center justify-between gap-4">
        <ModalTitle className="text-lg font-semibold tracking-tight">
          Share document
        </ModalTitle>
        <ModalCloseIcon />
      </div>
      <p
        className="mt-1 truncate text-sm text-muted-foreground"
        title={doc.filename}
      >
        {doc.filename}
      </p>

      <div className="mt-5 flex items-start justify-between gap-5 border-t pt-5">
        <div>
          <p id="public-access-label" className="text-sm font-medium">
            Public Access
          </p>
          <ModalDescription className="mt-1 text-sm text-muted-foreground">
            {!isPublic
              ? "Nobody outside your workspace can see this document. Turn this on to create a link that lets anyone open and download it, without an account."
              : shareIncludesFile
                ? "Anyone with the link can open and download this document, without an account. They also see its details, such as its size, dates and workspace name."
                : "Anyone with the link can see this document's details, such as its name, size and workspace. They can't open the file itself."}
          </ModalDescription>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={isPublic}
          aria-labelledby="public-access-label"
          onClick={() => setSharing(!isPublic)}
          disabled={isLoading}
          className={`mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded border transition-colors disabled:opacity-50 ${
            isPublic
              ? "border-foreground bg-foreground"
              : "border-input bg-card"
          }`}
        >
          <span
            className={`block size-4 rounded-[2px] transition-transform duration-150 ${
              isPublic
                ? "translate-x-[1.4rem] bg-background"
                : "translate-x-[0.2rem] bg-input"
            }`}
          />
        </button>
      </div>

      {isPublic && sharingToken && (
        <div className="mt-5 animate-in fade-in duration-150">
          <label htmlFor="public-link" className="text-sm font-medium">
            Public Link
          </label>
          <div className="mt-2 flex items-center gap-2">
            <input
              id="public-link"
              type="text"
              readOnly
              value={shareUrl}
              onFocus={(e) => e.target.select()}
              className="h-10 min-w-0 flex-1 rounded border border-input bg-card px-3 text-sm"
            />
            <Button variant="primary" onClick={copyToClipboard}>
              {copied ? "Copied!" : "Copy"}
            </Button>
          </div>
          {shareIncludesFile ? (
            <p className="mt-3 text-xs text-muted-foreground">
              If you turn sharing off, the link stops working at once. A file
              that someone just opened can stay reachable for up to 5 more
              minutes, and copies they downloaded stay with them.
            </p>
          ) : (
            <div className="mt-4 border-t pt-4 text-sm text-muted-foreground">
              <p>
                You can share the file too. Everyone who already has this link
                will then be able to open and download it.
              </p>
              <Button
                size="sm"
                onClick={() => setSharing(true)}
                disabled={isLoading}
                className="mt-3"
              >
                Also share the file
              </Button>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
