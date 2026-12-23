import React from "react";
import { Citation } from "@/components/chat/Citation";
import type { Citation as CitationData } from "@/lib/types";

/** Answer text with [1], [2] etc. turned into source buttons. */
export function MessageContent({
  content,
  citations = [],
}: {
  content: string;
  citations?: CitationData[];
}) {
  // The capture group keeps the numbers: text, "1", text, "2", text
  const parts = content.split(/\[(\d+)\]/);

  return parts.map((part, i) => {
    if (i % 2 === 0) return <React.Fragment key={i}>{part}</React.Fragment>;
    const number = Number(part);
    const citation = citations[number - 1];
    return citation ? (
      <Citation key={i} citation={citation} number={number} variant="inline" />
    ) : (
      <React.Fragment key={i}>{`[${part}]`}</React.Fragment>
    );
  });
}
