import React from "react";
import { formatBytes } from "@/lib/format";
import type { AnalyticsData } from "@/lib/types";

function LimitBar({
  label,
  used,
  limit,
}: {
  label: string;
  used: number;
  limit: number;
}) {
  const percentage = Math.min((used / limit) * 100, 100);
  return (
    <div>
      <div className="flex justify-between items-center mb-1.5">
        <span className="text-xs text-zinc-400">{label}</span>
        <span className="text-xs font-bold text-zinc-300 tabular-nums">
          {used} / {limit}
        </span>
      </div>
      <div className="w-full bg-zinc-900 rounded-full h-1.5">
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
    </div>
  );
}

export function UsagePanel({
  analytics: { usage, knowledgeBase },
}: {
  analytics: AnalyticsData;
}) {
  const totals = [
    ["Indexed", knowledgeBase.statusBreakdown.INDEXED ?? 0],
    ["Chunks", knowledgeBase.totalChunks.toLocaleString()],
    ["Storage", formatBytes(knowledgeBase.storageUsedBytes)],
  ];

  return (
    <div className="p-4 border-t border-white/5 bg-zinc-950/50">
      <h3 className="mb-2 text-[10px] font-semibold text-zinc-400 uppercase tracking-wider">
        This month
      </h3>
      <div className="mb-4 space-y-2.5">
        <LimitBar
          label="Workspace questions"
          used={usage.queryCount}
          limit={usage.queryLimit}
        />
        <LimitBar
          label="Your questions, all workspaces"
          used={usage.userQueryCount}
          limit={usage.userQueryLimit}
        />
        <LimitBar
          label="Documents processed"
          used={usage.processedCount}
          limit={usage.documentLimit}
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
