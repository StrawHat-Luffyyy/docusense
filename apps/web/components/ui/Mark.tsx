/** Text under a highlighter stroke. `sweep` draws the stroke once. */
export function Mark({
  children,
  sweep = false,
  delay = 0,
}: {
  children: React.ReactNode;
  sweep?: boolean;
  /** Milliseconds before the stroke starts */
  delay?: number;
}) {
  return (
    <mark
      className={`marked ${sweep ? "marked-sweep" : ""}`}
      style={sweep && delay ? { animationDelay: `${delay}ms` } : undefined}
    >
      {children}
    </mark>
  );
}

/** The shape of a source number. It needs a colour as well. */
export const citationShapeClass =
  "inline-flex h-[1.6em] min-w-[1.6em] shrink-0 items-center justify-center rounded px-[0.35em] font-mono text-[0.75em] font-medium leading-none";

/** A source number, in an answer and in the list below it. */
export const citationNumberClass = `${citationShapeClass} bg-marker text-marker-foreground`;
