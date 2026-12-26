"use client";

import { useState } from "react";
import { PageSheet } from "@/components/ui/PageSheet";
import { citationShapeClass } from "@/components/ui/Mark";
import { textButtonClass } from "@/components/ui/Button";
import { Answer } from "./Answer";
import {
  CHUNK_SIZE,
  COST,
  DEMO_FILE,
  demoFileUrl,
  UPLOAD_LINK,
  type DemoAnswer,
} from "./demo";

const DEMOS: DemoAnswer[] = [CHUNK_SIZE, UPLOAD_LINK, COST];

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

export function Sources() {
  const [demo, setDemo] = useState(DEMOS[0]);
  const isFound = demo.marks.length > 0;

  return (
    <section
      id="sources"
      className="scroll-mt-16 border-t border-border py-20 lg:py-28"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <h2 className="max-w-[20ch] text-4xl font-semibold leading-[1.05] tracking-[-0.03em] sm:text-5xl">
          Check it against the document
        </h2>
        <p className="mt-4 max-w-[56ch] text-lg leading-relaxed text-muted-foreground">
          We gave DocuSense its own technical guide. These answers were recorded
          from the live product and not edited.
        </p>

        <div
          role="group"
          aria-label="Recorded questions"
          className="mt-10 grid border-b border-border md:grid-cols-3"
        >
          {DEMOS.map((option) => (
            <button
              key={option.question}
              type="button"
              aria-pressed={option === demo}
              onClick={() => setDemo(option)}
              className="border-l-2 border-border px-4 py-3 text-left font-medium text-muted-foreground transition-colors hover:text-foreground aria-pressed:border-foreground aria-pressed:text-foreground md:border-b-2 md:border-l-0 md:pl-0 md:pr-6"
            >
              {option.question}
            </button>
          ))}
        </div>

        <div className="mt-10 grid gap-10 lg:grid-cols-[5fr_7fr] lg:gap-16">
          <div className="h-[26rem] overflow-hidden border border-paper-border sm:h-[34rem] lg:order-none">
            <PageSheet
              // A new page draws its own marks
              key={demo.question}
              page={demo.page}
              marks={demo.marks}
              sweep
              alt={
                isFound
                  ? `Page ${demo.page} of ${DEMO_FILE}, with the cited lines marked`
                  : `Page ${demo.page} of ${DEMO_FILE}, with nothing marked`
              }
              sizes="(min-width: 1600px) 48rem, (min-width: 1024px) 32rem, 100vw"
              className={`border-0 ${demo === UPLOAD_LINK ? "-translate-y-[28%]" : ""}`}
            />
          </div>

          <div aria-live="polite">
            <div className="text-xl leading-relaxed sm:text-2xl sm:leading-relaxed">
              <Answer demo={demo} />
            </div>
            {!isFound && (
              <p className="mt-4 max-w-[50ch] leading-relaxed text-muted-foreground">
                The guide says nothing about prices, so DocuSense does not
                guess. It still lists the closest passages it looked at.
              </p>
            )}

            <h3 className="mt-10 text-sm font-medium text-muted-foreground">
              Passages it read
            </h3>
            <ol className="mt-3 grid gap-3">
              {demo.citations.map(({ pageNumber, chunkIndex, score }, i) => (
                <li
                  key={chunkIndex}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1"
                >
                  <span
                    className={`${citationShapeClass} ${
                      demo.answer.includes(`[${i + 1}]`)
                        ? "bg-marker text-marker-foreground"
                        : "border border-border text-muted-foreground"
                    }`}
                  >
                    {i + 1}
                  </span>
                  <a
                    href={demoFileUrl(pageNumber)}
                    target="_blank"
                    rel="noreferrer"
                    className={textButtonClass}
                  >
                    Page {pageNumber}
                  </a>
                  <span className="font-mono text-xs text-muted-foreground">
                    similarity {score.toFixed(2)}
                  </span>
                </li>
              ))}
            </ol>
            <p className="mt-8 font-mono text-xs text-muted-foreground">
              Searched in {seconds(demo.metadata.retrievalTimeMs)}, written in{" "}
              {seconds(demo.metadata.generationTimeMs)}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
