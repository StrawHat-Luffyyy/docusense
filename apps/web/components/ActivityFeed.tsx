import React from "react";
import { getRelativeTime } from "@/lib/format";
import type { ActivityItem } from "@/lib/types";

const MAX_ITEMS = 4;

const LABELS: Record<string, string> = {
  uploaded: "Added",
  indexed: "Ready",
  processing: "Reading",
  failed: "Failed",
  shared: "Shared",
};

export default function ActivityFeed({ items }: { items: ActivityItem[] }) {
  if (!items || items.length === 0) return null;

  return (
    <section aria-labelledby="activity-title" className="border-t px-4 py-3">
      <h2 id="activity-title" className="mb-1.5 text-xs font-semibold">
        Recent
      </h2>
      <ul className="space-y-1 text-xs">
        {items.slice(0, MAX_ITEMS).map((item) => (
          <li key={`${item.id}-${item.action}`} className="flex gap-2">
            <span className="w-13 shrink-0 text-muted-foreground">
              {LABELS[item.action] ?? LABELS.uploaded}
            </span>
            <span className="min-w-0 flex-1 truncate" title={item.filename}>
              {item.filename}
            </span>
            <span className="shrink-0 text-muted-foreground">
              {getRelativeTime(item.timestamp)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
