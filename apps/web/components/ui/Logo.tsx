/** A page with one marked line. */
export function LogoMark({ className = "h-6 w-6" }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className={className} fill="none">
      <rect
        x="4"
        y="2"
        width="16"
        height="20"
        rx="1.5"
        className="fill-paper stroke-foreground"
        strokeWidth="1.5"
      />
      <path
        d="M7.5 7h9M7.5 17.5h5.5"
        className="stroke-paper-foreground"
        strokeWidth="1.5"
      />
      <rect x="6.5" y="10" width="11" height="4.5" className="fill-marker" />
      <path
        d="M7.5 12.25h9"
        className="stroke-marker-foreground"
        strokeWidth="1.5"
      />
    </svg>
  );
}

export function Logo({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      <LogoMark />
      <span className="text-[1.0625rem] font-semibold tracking-tight">
        DocuSense
      </span>
    </span>
  );
}
