import Image from "next/image";
import { twMerge } from "tailwind-merge";

/** Left, top, width and height, in percent of the page. */
export type MarkRect = readonly number[];

/**
 * A page of the demo document (public/demo/rag-architecture.pdf) with passages
 * marked. The page is a picture, so `alt` has to say what matters on it, and
 * stays empty where the text next to it already does.
 */
export function PageSheet({
  page,
  marks = [],
  sweep = false,
  alt = "",
  sizes,
  priority,
  className,
  children,
}: {
  page: number;
  marks?: readonly MarkRect[];
  /** Draws the marks once, line after line */
  sweep?: boolean;
  alt?: string;
  sizes: string;
  priority?: boolean;
  className?: string;
  /** More on top of the page, placed in percent */
  children?: React.ReactNode;
}) {
  return (
    <div
      className={twMerge(
        "relative isolate border border-paper-border bg-white dark:brightness-90",
        className,
      )}
    >
      <Image
        src={`/demo/pages/${page}.webp`}
        alt={alt}
        width={1120}
        height={1587}
        sizes={sizes}
        priority={priority}
        fetchPriority={priority ? "high" : undefined}
        className="block h-auto w-full"
      />
      {marks.map(([left, top, width, height], index) => (
        <span
          key={index}
          aria-hidden
          className={`absolute origin-left bg-marker mix-blend-multiply ${sweep ? "mark-draw" : ""}`}
          style={{
            left: `${left}%`,
            top: `${top}%`,
            width: `${width}%`,
            height: `${height}%`,
            animationDelay: sweep ? `${200 + index * 300}ms` : undefined,
          }}
        />
      ))}
      {children}
    </div>
  );
}
