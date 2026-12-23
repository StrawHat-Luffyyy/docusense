"use client";

import React, { useState } from "react";
import { BarChart3, ChevronDown, ChevronUp } from "lucide-react";
import type { RetrievalMetadata } from "@/lib/types";

/** Expandable panel with how an answer was retrieved and generated. */
export function RetrievalInspector({
  metadata,
}: {
  metadata: RetrievalMetadata;
}) {
  const [isExpanded, setIsExpanded] = useState(false);
  const Chevron = isExpanded ? ChevronUp : ChevronDown;

  const stats = [
    ["Chunks", metadata.chunksRetrieved],
    ["Confidence", `${Math.round(metadata.avgConfidence * 100)}%`],
    ["Retrieval", `${metadata.retrievalTimeMs}ms`],
    ["Generation", `${metadata.generationTimeMs}ms`],
  ];
  const details = [
    ["Embedding", metadata.embeddingModel],
    ["LLM", metadata.llmModel],
    ["Citations", metadata.citationCount],
  ];

  return (
    <div className="mt-3">
      <button
        type="button"
        aria-expanded={isExpanded}
        onClick={() => setIsExpanded(!isExpanded)}
        className="inline-flex items-center gap-1.5 text-[11px] font-medium text-zinc-500 hover:text-zinc-300 transition-colors"
      >
        <BarChart3 className="w-3 h-3" />
        Retrieval Inspector
        <Chevron className="w-3 h-3" />
      </button>
      {isExpanded && (
        <div className="mt-2 rounded-lg border border-white/5 bg-zinc-900/50 p-3 animate-in fade-in duration-200">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {stats.map(([label, value]) => (
              <div key={label}>
                <p className="text-[10px] font-medium text-zinc-500 uppercase tracking-wider">
                  {label}
                </p>
                <p className="text-sm font-bold text-zinc-200 tabular-nums">
                  {value}
                </p>
              </div>
            ))}
          </div>
          <div className="mt-3 pt-3 border-t border-white/5 flex flex-wrap gap-3">
            {details.map(([label, value]) => (
              <div key={label} className="flex items-center gap-1.5">
                <span className="text-[10px] text-zinc-500">{label}:</span>
                <span className="text-[10px] font-mono font-medium text-zinc-300 bg-white/5 px-1.5 py-0.5 rounded">
                  {value}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
