import { Fragment } from "react";
import { citationNumberClass } from "@/components/ui/Mark";
import { demoFileUrl, type DemoAnswer } from "./demo";

/**
 * A recorded answer. Its numbers open the demo document at the cited page, or
 * are plain with `linked={false}`.
 */
export function Answer({
  demo,
  linked = true,
}: {
  demo: DemoAnswer;
  linked?: boolean;
}) {
  // The capture group keeps the numbers: text, "1", text, "2", text
  return (
    <p className="whitespace-pre-line">
      {demo.answer.split(/\[(\d+)\]/).map((part, i) => {
        if (i % 2 === 0) return <Fragment key={i}>{part}</Fragment>;
        if (!linked) {
          return (
            <span key={i} data-number className={citationNumberClass}>
              {part}
            </span>
          );
        }
        const page = demo.citations[Number(part) - 1].pageNumber;
        return (
          <a
            key={i}
            href={demoFileUrl(page)}
            target="_blank"
            rel="noreferrer"
            aria-label={`Source ${part}, page ${page} (opens the PDF)`}
            className={`${citationNumberClass} hover:underline`}
          >
            {part}
          </a>
        );
      })}
    </p>
  );
}
