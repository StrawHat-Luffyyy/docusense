"use client";

import React from "react";
import { Plus } from "lucide-react";
import ActivityFeed from "@/components/ActivityFeed";
import {
  DocumentCard,
  type DocumentActions,
} from "@/components/documents/DocumentCard";
import { UsagePanel } from "@/components/documents/UsagePanel";
import { useAnalytics, useDocuments } from "@/hooks/useWorkspace";
import { getErrorMessage } from "@/lib/api/errors";

/** The left column: documents, recent activity and usage. */
export function DocumentLibrary({
  className,
  onUploadClick,
  ...actions
}: {
  className: string;
  onUploadClick: () => void;
} & DocumentActions) {
  const documents = useDocuments();
  const analytics = useAnalytics();
  const docs = documents.data;

  // One notice for both requests, since one retry covers both
  const failed = [documents, analytics].filter((query) => query.isError);
  const chunkCount = analytics.data?.knowledgeBase.totalChunks;

  return (
    <aside
      aria-label="Knowledge Library"
      className={`w-full md:w-80 shrink-0 min-h-0 overflow-y-auto md:border-r border-white/5 bg-zinc-950 flex-col ${className}`}
    >
      <div className="px-5 py-4 border-b border-white/5 flex items-center justify-between">
        <div>
          <h1 className="text-sm font-semibold text-white">
            Knowledge Library
          </h1>
          {docs && (
            <p className="text-xs text-zinc-400 mt-0.5">
              {docs.length} document{docs.length !== 1 ? "s" : ""}
              {chunkCount !== undefined &&
                ` · ${chunkCount.toLocaleString()} chunk${chunkCount !== 1 ? "s" : ""}`}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={onUploadClick}
          className="flex items-center justify-center w-7 h-7 rounded-lg border border-white/10 text-zinc-300 hover:bg-white/5 transition-colors"
          aria-label="Add documents"
          title="Add documents"
        >
          <Plus className="w-4 h-4" />
        </button>
      </div>

      {failed.length > 0 && (
        <div
          role="alert"
          className="mx-3 mt-3 rounded-xl border border-red-500/20 bg-red-500/10 px-3 py-2 text-xs text-red-300"
        >
          <p>
            {getErrorMessage(
              failed[0].error,
              "Couldn't load your workspace. Please try again.",
            )}
          </p>
          <button
            type="button"
            onClick={() => failed.forEach((query) => void query.refetch())}
            className="mt-1 font-medium text-indigo-400 hover:text-indigo-300"
          >
            Try again
          </button>
        </div>
      )}

      <div className="flex-1 min-h-48 overflow-y-auto px-3 py-3">
        {documents.isPending && (
          <p className="text-sm text-zinc-400 text-center mt-10">
            Loading workspace...
          </p>
        )}
        {docs?.length === 0 && (
          <div className="text-center mt-10 px-4">
            <p className="text-sm text-zinc-400 mb-3">
              No documents uploaded yet.
            </p>
            <button
              type="button"
              onClick={onUploadClick}
              className="text-xs font-medium text-indigo-400 hover:text-indigo-300"
            >
              Upload your first document
            </button>
          </div>
        )}
        {docs && docs.length > 0 && (
          <ul className="space-y-2">
            {docs.map((doc) => (
              <DocumentCard key={doc.id} doc={doc} {...actions} />
            ))}
          </ul>
        )}
      </div>

      {analytics.data && (
        <>
          <ActivityFeed items={analytics.data.activityFeed} />
          <UsagePanel analytics={analytics.data} />
        </>
      )}
    </aside>
  );
}
