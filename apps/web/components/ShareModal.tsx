"use client";

import React, { useState } from "react";
import { toast } from "sonner";
import { X, Globe, Link } from "lucide-react";
import {
  Modal,
  ModalClose,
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
    <Modal
      onClose={onClose}
      className="bg-card border border-border rounded-2xl p-6 max-w-md shadow-2xl text-foreground animate-modal-in"
    >
      <div className="flex justify-between items-center mb-2">
        <ModalTitle className="text-lg font-semibold tracking-tight flex items-center gap-2">
          <Globe className="w-4 h-4 text-primary" />
          Share Document
        </ModalTitle>
        <ModalClose
          aria-label="Close"
          className="text-muted-foreground hover:text-foreground rounded-lg p-1 hover:bg-muted/80 transition-colors"
        >
          <X className="w-4 h-4" />
        </ModalClose>
      </div>

      <p className="text-xs text-muted-foreground mt-1 truncate font-mono bg-muted/30 px-2.5 py-1.5 rounded border border-border/50">
        {doc.filename}
      </p>

      <div className="flex items-center justify-between gap-4 p-4 bg-muted/20 border border-border rounded-xl mb-6 mt-4">
        <div>
          <p
            id="public-access-label"
            className="text-sm font-semibold text-foreground"
          >
            Public Access
          </p>
          <ModalDescription className="text-xs text-muted-foreground">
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
          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50 ${isPublic ? "bg-primary" : "bg-muted-foreground/30"}`}
        >
          <span
            className={`pointer-events-none block h-4 w-4 rounded-full bg-background shadow-lg ring-0 transition-transform duration-200 ${isPublic ? "translate-x-6" : "translate-x-1"}`}
          />
        </button>
      </div>

      {isPublic && sharingToken && (
        <div className="space-y-2 animate-in fade-in duration-300">
          <label
            htmlFor="public-link"
            className="text-xs font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5"
          >
            <Link className="w-3 h-3" />
            Public Link
          </label>
          <div className="flex items-center gap-2">
            <input
              id="public-link"
              type="text"
              readOnly
              value={shareUrl}
              onFocus={(e) => e.target.select()}
              className="min-w-0 flex-1 p-2 text-sm border border-border rounded-lg bg-muted/10 text-muted-foreground outline-none focus:border-primary/50 transition-colors"
            />
            <button
              type="button"
              onClick={copyToClipboard}
              className="px-4 py-2 bg-primary text-primary-foreground text-sm font-semibold rounded-lg hover:bg-primary/90 transition active:scale-95 shrink-0"
            >
              {copied ? "Copied!" : "Copy"}
            </button>
          </div>
          {shareIncludesFile ? (
            <p className="text-xs text-muted-foreground">
              If you turn sharing off, the link stops working at once. A file
              that someone just opened can stay reachable for up to 5 more
              minutes, and copies they downloaded stay with them.
            </p>
          ) : (
            <div className="rounded-xl border border-border bg-muted/20 p-3 text-xs text-muted-foreground">
              <p>
                You can share the file too. Everyone who already has this link
                will then be able to open and download it.
              </p>
              <button
                type="button"
                onClick={() => setSharing(true)}
                disabled={isLoading}
                className="mt-2 rounded-lg border border-border bg-muted px-3 py-1.5 font-medium text-foreground hover:bg-muted/80 transition disabled:opacity-50"
              >
                Also share the file
              </button>
            </div>
          )}
        </div>
      )}

      <div className="mt-8 flex justify-end">
        <ModalClose className="px-4 py-2 text-sm font-medium text-foreground bg-muted border border-border rounded-lg hover:bg-muted/80 transition">
          Close
        </ModalClose>
      </div>
    </Modal>
  );
}
