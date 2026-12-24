"use client";

import React, { useState } from "react";
import { ChevronDown } from "lucide-react";
import type { RetrievalMetadata } from "@/lib/types";

const milliseconds = (value: number) => `${value.toLocaleString("en-US")} ms`;

/** Expandable details of how an answer was found and written. */
export function RetrievalInspector({
  metadata,
}: {
  metadata: RetrievalMetadata;
}) {
  const [isExpanded, setIsExpanded] = useState(false);

  const details = [
    ["Passages found", metadata.chunksRetrieved],
    ["Average match", `${Math.round(metadata.avgConfidence * 100)}%`],
    ["Search", milliseconds(metadata.retrievalTimeMs)],
    ["Writing", milliseconds(metadata.generationTimeMs)],
    ["Search model", metadata.embeddingModel],
    ["Answer model", metadata.llmModel],
  ];

  return (
    <div className="mt-3 text-sm">
      <button
        type="button"
        aria-expanded={isExpanded}
        onClick={() => setIsExpanded(!isExpanded)}
        className="inline-flex items-center gap-1.5 text-muted-foreground transition-colors hover:text-foreground"
      >
        How this was found
        <ChevronDown
          aria-hidden
          className={`size-3.5 transition-transform ${isExpanded ? "rotate-180" : ""}`}
        />
      </button>
      {isExpanded && (
        <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-3 animate-in fade-in duration-150 sm:grid-cols-3">
          {details.map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="font-mono text-xs break-words">{value}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
