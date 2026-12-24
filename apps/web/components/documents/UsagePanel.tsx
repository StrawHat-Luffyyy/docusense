import React from "react";
import { formatBytes } from "@/lib/format";
import type { AnalyticsData } from "@/lib/types";

function limitColor(used: number, limit: number): string {
  if (used > limit * 0.9) return "text-destructive";
  if (used > limit * 0.75) return "text-warning";
  return "";
}

export function UsagePanel({
  analytics: { usage, knowledgeBase },
}: {
  analytics: AnalyticsData;
}) {
  const limits = [
    ["Workspace questions", usage.queryCount, usage.queryLimit],
    [
      "Your questions, all workspaces",
      usage.userQueryCount,
      usage.userQueryLimit,
    ],
    ["Documents processed", usage.processedCount, usage.documentLimit],
  ] as const;

  return (
    <section aria-labelledby="usage-title" className="border-t px-4 py-3">
      <h2 id="usage-title" className="mb-1.5 text-xs font-semibold">
        Used this month
      </h2>
      <dl className="space-y-1 text-xs">
        {limits.map(([label, used, limit]) => (
          <div key={label} className="flex justify-between gap-3">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className={`font-mono ${limitColor(used, limit)}`}>
              {used} / {limit}
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 text-xs text-muted-foreground">
        {formatBytes(knowledgeBase.storageUsedBytes)} stored
      </p>
    </section>
  );
}
