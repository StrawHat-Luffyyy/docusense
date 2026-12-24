import Link from "next/link";
import { buttonVariants } from "@/components/ui/Button";
import { Logo } from "@/components/ui/Logo";
import { DOCS_URL, ISSUES_URL } from "./links";

const LINKS = [
  { label: "Product", href: "#product" },
  { label: "How it works", href: "#how-it-works" },
  { label: "Sources", href: "#sources" },
  { label: "Docs", href: DOCS_URL },
  { label: "Report an issue", href: ISSUES_URL },
];

export function Footer() {
  return (
    <footer className="border-t border-border">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="py-24 lg:py-32">
          <h2 className="max-w-[16ch] text-4xl font-semibold leading-[1.05] tracking-[-0.03em] sm:text-6xl">
            Bring a document and ask it something.
          </h2>
          <Link
            href="/sign-up"
            className={buttonVariants({
              variant: "primary",
              size: "lg",
              className: "mt-8",
            })}
          >
            Get started
          </Link>
        </div>
        <div className="flex flex-col gap-6 border-t border-border py-8 md:flex-row md:items-center md:justify-between">
          <Link href="/" className="self-start rounded">
            <Logo />
          </Link>
          <nav aria-label="Footer" className="flex flex-wrap gap-x-6 gap-y-3">
            {LINKS.map(({ label, href }) => (
              <Link
                key={label}
                href={href}
                className="rounded text-sm text-muted-foreground transition-colors hover:text-foreground"
              >
                {label}
              </Link>
            ))}
          </nav>
        </div>
      </div>
    </footer>
  );
}
