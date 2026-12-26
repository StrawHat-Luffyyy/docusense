"use client";

import { useEffect, useRef, useState } from "react";
import {
  LazyMotion,
  domAnimation,
  useScroll,
  useSpring,
  useTransform,
  type MotionValue,
} from "motion/react";
import * as m from "motion/react-m";
import { PageSheet } from "@/components/ui/PageSheet";
import { Answer } from "./Answer";
import { CHUNK_SIZE, PASSAGES } from "./demo";
import { PassageImage, TEXT_LEFT, TEXT_WIDTH } from "./Passage";

/* All places are in percent of the stage, which is 5 wide and 4 high. The page
   stands in the middle at full height. */
const PAGE_WIDTH = (1120 / 1587) * (4 / 5) * 100;
const PAGE_LEFT = (100 - PAGE_WIDTH) / 2;
const TILE_LEFT = PAGE_LEFT + (TEXT_LEFT / 100) * PAGE_WIDTH;
const TILE_WIDTH = (TEXT_WIDTH / 100) * PAGE_WIDTH;

/* The passages in five columns, in the order of the document */
const COLUMNS = [
  [0, 1, 2],
  [3, 4, 5, 6, 7],
  [8, 9, 10, 11],
  [12, 13, 14, 15],
  [16, 17, 18, 19],
];
/* Everything is up to 1.5 times as large on a big screen, see globals.css */
const PAGE_SIZES = "(min-width: 1600px) 48rem, 32rem";
const SCALE = 0.39;
const GAP = 2.6;

const SLOTS = COLUMNS.flatMap((column, c) => {
  let top = 8;
  return column.map((index) => {
    const slot = { index, left: c * 20 + (20 - TILE_WIDTH * SCALE) / 2, top };
    top += PASSAGES[index][2] * SCALE + GAP;
    return slot;
  });
});

/** Rank of a passage among the three that were found, or -1 */
const rankOf = (index: number) =>
  CHUNK_SIZE.citations.findIndex(({ chunkIndex }) => chunkIndex === index);

/* When things happen, as a part of the way through the scene */
const SPLIT = [0.13, 0.3];
const FOUND = [0.4, 0.47];
const WRITE = 0.58;
const RETURN = [0.76, 0.87];

/** When each caption comes and goes */
const CAPTION_TIMES = [
  [-1, -0.5, 0.1, 0.13],
  [0.15, 0.18, 0.34, 0.37],
  [0.38, 0.41, 0.54, 0.57],
  [0.57, 0.6, 0.73, 0.76],
  [0.77, 0.8, 1.5, 2],
];

function Caption({
  progress,
  times,
  title,
  text,
}: {
  progress: MotionValue<number>;
  times: number[];
  title: string;
  text: string;
}) {
  const opacity = useTransform(progress, times, [0, 1, 1, 0]);
  const y = useTransform(progress, times, [12, 0, 0, -12]);
  return (
    <m.li style={{ opacity, y }} className="col-start-1 row-start-1">
      <h3 className="text-xl font-semibold">{title}</h3>
      <p className="mt-2 max-w-[40ch] leading-relaxed text-muted-foreground">
        {text}
      </p>
    </m.li>
  );
}

function Tile({
  progress,
  index,
  left,
  top,
}: {
  progress: MotionValue<number>;
  index: number;
  left: number;
  top: number;
}) {
  const [page, pageTop, height] = PASSAGES[index];
  const rank = rankOf(index);
  const isCited = rank === 0;
  const isOnPage = page === CHUNK_SIZE.page;

  // From its place on the page to its place in the grid, in its own size
  const x = `${((left - TILE_LEFT) / TILE_WIDTH) * 100}%`;
  const y = `${((top - pageTop) / height) * 100}%`;
  // Only the passages of the page on show travel. The cited one comes back.
  const times = isOnPage ? [...SPLIT, ...RETURN] : [0, 1];
  const move = <T,>(home: T, away: T) =>
    isOnPage ? [home, away, away, isCited ? home : away] : [away, away];

  const appear = isOnPage ? SPLIT[0] - 0.02 : 0.22 + index * 0.005;
  const opacity = useTransform(
    progress,
    [appear, appear + 0.03, ...FOUND, RETURN[0], RETURN[0] + 0.05, 0.88, 0.91],
    rank < 0
      ? [0, 1, 1, 0.16, 0.16, 0, 0, 0]
      : [0, 1, 1, 1, 1, isCited ? 1 : 0, isCited ? 1 : 0, 0],
  );
  const rankOpacity = useTransform(
    progress,
    [...FOUND, RETURN[0], RETURN[0] + 0.03],
    [0, 1, 1, 0],
  );

  return (
    <m.div
      className="absolute origin-top-left overflow-hidden border-2 border-paper-border bg-white"
      style={{
        left: `${TILE_LEFT}%`,
        top: `${pageTop}%`,
        width: `${TILE_WIDTH}%`,
        height: `${height}%`,
        x: useTransform(progress, times, move("0%", x)),
        y: useTransform(progress, times, move("0%", y)),
        scale: useTransform(progress, times, move(1, SCALE)),
        opacity,
        zIndex: isCited ? 1 : undefined,
      }}
    >
      <PassageImage index={index} sizes={isOnPage ? PAGE_SIZES : "13rem"} />
      {rank >= 0 && (
        <m.span
          style={{ opacity: rankOpacity }}
          className="absolute inset-0 border-[5px] border-foreground"
        >
          <span className="absolute right-0 top-0 flex size-16 items-center justify-center bg-marker font-mono text-4xl font-medium text-marker-foreground">
            {rank + 1}
          </span>
        </m.span>
      )}
    </m.div>
  );
}

function PageMark({
  progress,
  index,
}: {
  progress: MotionValue<number>;
  index: number;
}) {
  const [left, top, width, height] = CHUNK_SIZE.marks[index];
  const start = 0.93 + index * 0.02;
  return (
    <m.span
      data-mark
      className="absolute origin-left bg-marker mix-blend-multiply"
      style={{
        left: `${left}%`,
        top: `${top}%`,
        width: `${width}%`,
        height: `${height}%`,
        scaleX: useTransform(progress, [start, start + 0.03], [0, 1]),
      }}
    />
  );
}

/** The line from the first number in the answer to the first mark. */
function useLeaderLine(frame: React.RefObject<HTMLDivElement | null>) {
  const [line, setLine] = useState("");
  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const measure = () => {
      const from = element.querySelector("[data-number]");
      const page = element.querySelector("[data-page]");
      if (!from || !page) return;
      const box = element.getBoundingClientRect();
      if (box.width === 0) return;
      const a = from.getBoundingClientRect();
      const p = page.getBoundingClientRect();
      // The mark itself is scaled to nothing until it is drawn
      const [left, top, , height] = CHUNK_SIZE.marks[0];
      const x1 = a.right - box.left + 6;
      const y1 = a.top - box.top + a.height / 2;
      const x2 = p.left - box.left + (left / 100) * p.width;
      const y2 = p.top - box.top + ((top + height / 2) / 100) * p.height;
      const bend = p.left - box.left - 28;
      setLine(`M${x1} ${y1}H${bend}V${y2}H${x2}`);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [frame]);
  return line;
}

/**
 * One recorded question, from the page to the answer and back, driven by
 * scrolling. The page scrolls normally: the scene only stays in view.
 */
export function ScrollScene({
  captions,
}: {
  captions: { title: string; text: string }[];
}) {
  const scene = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const line = useLeaderLine(frame);
  const { scrollYProgress } = useScroll({
    target: scene,
    offset: ["start start", "end end"],
  });
  const progress = useSpring(scrollYProgress, {
    stiffness: 260,
    damping: 40,
    restDelta: 0.0005,
  });

  const pageOpacity = useTransform(
    progress,
    [SPLIT[0], SPLIT[0] + 0.05, RETURN[1] - 0.02, RETURN[1] + 0.02],
    [1, 0, 0, 1],
  );
  const questionOpacity = useTransform(progress, [0.37, 0.4], [0, 1]);
  const answerOpacity = useTransform(progress, [WRITE, WRITE + 0.05], [0, 1]);
  const lineLength = useTransform(progress, [0.88, 0.94], [0, 1]);

  return (
    <LazyMotion features={domAnimation} strict>
      <div ref={scene} className="relative hidden h-[480vh] scene:block">
        <div className="sticky top-16 h-[calc(100dvh-4rem)] overflow-hidden">
          <div
            ref={frame}
            className="relative mx-auto grid h-full max-w-7xl grid-cols-[minmax(0,5fr)_minmax(0,8fr)] items-center gap-10 px-8"
          >
            <div>
              <h2 className="text-3xl font-semibold leading-[1.05] tracking-[-0.03em] xl:text-5xl">
                From a page to an answer, and back
              </h2>
              <ol className="mt-8 grid">
                {captions.map((caption, i) => (
                  <Caption
                    key={caption.title}
                    progress={progress}
                    times={CAPTION_TIMES[i]}
                    {...caption}
                  />
                ))}
              </ol>
              {/* Only fades: the line is measured from the number in here */}
              <m.div
                style={{ opacity: questionOpacity }}
                className="mt-8 border-t border-border pt-6"
              >
                <p className="font-medium">{CHUNK_SIZE.question}</p>
                <m.div
                  style={{ opacity: answerOpacity }}
                  className="mt-3 leading-relaxed"
                >
                  <Answer demo={CHUNK_SIZE} linked={false} />
                </m.div>
              </m.div>
            </div>

            <div
              aria-hidden
              className="relative mx-auto aspect-[5/4] w-full max-w-[calc((100dvh-8rem)*1.25)]"
            >
              <m.div
                data-page
                style={{
                  opacity: pageOpacity,
                  left: `${PAGE_LEFT}%`,
                  width: `${PAGE_WIDTH}%`,
                }}
                className="absolute top-0"
              >
                <PageSheet page={CHUNK_SIZE.page} sizes={PAGE_SIZES}>
                  {CHUNK_SIZE.marks.map((_, i) => (
                    <PageMark key={i} progress={progress} index={i} />
                  ))}
                </PageSheet>
              </m.div>
              {SLOTS.map((slot) => (
                <Tile key={slot.index} progress={progress} {...slot} />
              ))}
            </div>

            {/* Drawn last, so that it lies over the page */}
            <svg
              aria-hidden
              className="pointer-events-none absolute inset-0 size-full text-foreground"
            >
              {line && (
                <m.path
                  d={line}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  style={{ pathLength: lineLength, opacity: lineLength }}
                />
              )}
            </svg>
          </div>
        </div>
      </div>
    </LazyMotion>
  );
}
