"use client";

import React, { useState } from "react";
import { useAuth } from "@clerk/nextjs";
import ChatInterface from "@/components/chat/ChatInterface";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { DocumentLibrary } from "@/components/documents/DocumentLibrary";
import { UploadModal } from "@/components/documents/UploadModal";
import ShareModal from "@/components/ShareModal";
import { DocumentViewerProvider } from "@/components/viewer/DocumentViewer";
import { useCurrentMember } from "@/hooks/useCurrentMember";
import { useDocumentUpload } from "@/hooks/useDocumentUpload";
import {
  useDeleteDocument,
  useDocuments,
  useRefreshWorkspace,
  useRetryDocument,
} from "@/hooks/useWorkspace";
import type { DocumentItem } from "@/lib/types";

export default function DashboardPage() {
  const { orgId } = useAuth();
  // The key starts everything over on an organization switch: the chat, a
  // running answer or upload, and open dialogs all belong to one workspace
  return orgId ? (
    <DocumentViewerProvider key={orgId}>
      <Workspace />
    </DocumentViewerProvider>
  ) : null;
}

type MobileTab = "chat" | "documents";

function Workspace() {
  const [mobileTab, setMobileTab] = useState<MobileTab>("chat");
  const [isUploadOpen, setIsUploadOpen] = useState(false);
  const [docToShare, setDocToShare] = useState<DocumentItem | null>(null);
  const [docToDelete, setDocToDelete] = useState<DocumentItem | null>(null);

  const { canManageDocuments } = useCurrentMember();
  const { data: documents } = useDocuments();
  const uploads = useDocumentUpload();
  const refresh = useRefreshWorkspace();
  const { deleteDocument, deletingIds } = useDeleteDocument();
  const { retryDocument, retryingIds } = useRetryDocument();

  return (
    <div className="flex flex-1 min-w-0 flex-col md:flex-row">
      {/* Phones show one column at a time */}
      <div className="md:hidden flex shrink-0 gap-1 border-b border-white/5 p-2">
        {(
          [
            ["chat", "Chat"],
            ["documents", "Documents"],
          ] as const
        ).map(([tab, label]) => (
          <button
            key={tab}
            type="button"
            aria-pressed={mobileTab === tab}
            onClick={() => setMobileTab(tab)}
            className={`flex-1 rounded-lg py-2 text-sm font-medium transition-colors ${
              mobileTab === tab
                ? "bg-white/10 text-white"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <DocumentLibrary
        className={`flex-1 md:flex-none md:flex ${mobileTab === "documents" ? "flex" : "hidden"}`}
        onUploadClick={() => setIsUploadOpen(true)}
        canManage={canManageDocuments}
        deletingIds={deletingIds}
        retryingIds={retryingIds}
        onShare={setDocToShare}
        onDelete={setDocToDelete}
        onRetry={retryDocument}
      />

      <div
        className={`flex-1 min-w-0 min-h-0 relative md:block ${mobileTab === "chat" ? "block" : "hidden"}`}
      >
        <ChatInterface
          onAnswerStarted={refresh}
          isWorkspaceEmpty={documents?.length === 0}
        />
      </div>

      {docToShare && (
        <ShareModal
          document={docToShare}
          onClose={() => setDocToShare(null)}
          onShareChange={refresh}
        />
      )}

      {isUploadOpen && (
        <UploadModal onClose={() => setIsUploadOpen(false)} {...uploads} />
      )}

      {docToDelete && (
        <ConfirmDialog
          title="Delete document?"
          description={`"${docToDelete.filename}" will be permanently removed. This can't be undone.`}
          onConfirm={() => {
            deleteDocument(docToDelete);
            setDocToDelete(null);
          }}
          onCancel={() => setDocToDelete(null)}
        />
      )}
    </div>
  );
}
