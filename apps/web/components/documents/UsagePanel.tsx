import React from "react";
import { formatBytes } from "@/lib/format";
import type { AnalyticsData } from "@/lib/types";

export function UsagePanel({
  analytics: { usage, knowledgeBase },
}: {
  analytics: AnalyticsData;
}) {
  const { queryCount, queryLimit } = usage;
  const percentage = Math.min((queryCount / queryLimit) * 100, 100);
  const totals = [
    ["Indexed", knowledgeBase.statusBreakdown.INDEXED ?? 0],
    ["Chunks", knowledgeBase.totalChunks.toLocaleString()],
    ["Storage", formatBytes(knowledgeBase.storageUsedBytes)],
  ];

  return (
    <div className="p-4 border-t border-white/5 bg-zinc-950/50">
      <div className="flex justify-between items-center mb-2">
        <span className="text-[10px] font-semibold text-zinc-400 uppercase tracking-wider">
          AI Queries
        </span>
        <span className="text-xs font-bold text-zinc-300 tabular-nums">
          {queryCount} / {queryLimit}
        </span>
      </div>
      <div className="w-full bg-zinc-900 rounded-full h-1.5 mb-4">
        <div
          className={`h-1.5 rounded-full transition-all ${
            percentage > 90
              ? "bg-red-500"
              : percentage > 75
                ? "bg-amber-500"
                : "bg-indigo-500"
          }`}
          style={{ width: `${percentage}%` }}
        />
      </div>
      <div className="grid grid-cols-3 gap-2 divide-x divide-white/5">
        {totals.map(([label, value]) => (
          <div key={label} className="text-center">
            <p className="text-sm font-bold text-zinc-200 tabular-nums">
              {value}
            </p>
            <p className="text-[10px] text-zinc-400">{label}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
