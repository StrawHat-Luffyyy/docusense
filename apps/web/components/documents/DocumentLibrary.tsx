"use client";

import React from "react";
import { Plus } from "lucide-react";
import ActivityFeed from "@/components/ActivityFeed";
import {
  DocumentCard,
  type DocumentActions,
} from "@/components/documents/DocumentCard";
import { UsagePanel } from "@/components/documents/UsagePanel";
import { Button, textButtonClass } from "@/components/ui/Button";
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

  return (
    <aside
      aria-label="Documents"
      className={`min-h-0 w-full shrink-0 flex-col overflow-y-auto md:w-76 md:border-r ${className}`}
    >
      <div className="flex h-12 shrink-0 items-center justify-between border-b pr-2 pl-4">
        <h1 className="flex items-baseline gap-2 text-sm font-semibold">
          Documents
          {docs && docs.length > 0 && (
            <span className="font-mono text-xs font-normal text-muted-foreground">
              {docs.length}
            </span>
          )}
        </h1>
        <Button
          variant="ghost"
          size="sm"
          onClick={onUploadClick}
          aria-label="Add documents"
        >
          <Plus aria-hidden className="size-4" />
          Add
        </Button>
      </div>

      {failed.length > 0 && (
        <div
          role="alert"
          className="border-b px-4 py-3 text-sm text-destructive"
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
            className={`mt-1 ${textButtonClass}`}
          >
            Try again
          </button>
        </div>
      )}

      <div className="min-h-48 flex-1 overflow-y-auto">
        {documents.isPending && (
          <div role="status" aria-label="Loading documents">
            {[0, 1, 2].map((row) => (
              <div key={row} className="animate-pulse border-b px-4 py-3">
                <div className="h-4 w-3/4 rounded bg-muted" />
                <div className="mt-2.5 h-3 w-1/2 rounded bg-muted" />
              </div>
            ))}
          </div>
        )}
        {docs?.length === 0 && (
          <div className="px-4 py-6 text-sm">
            <p className="mb-2 text-muted-foreground">No documents yet.</p>
            <button
              type="button"
              onClick={onUploadClick}
              className={textButtonClass}
            >
              Add your first document
            </button>
          </div>
        )}
        {docs && docs.length > 0 && (
          <ul className="divide-y border-b">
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
