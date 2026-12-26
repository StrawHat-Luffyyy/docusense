import Link from "next/link";
import { buttonVariants } from "@/components/ui/Button";
import { PageSheet } from "@/components/ui/PageSheet";
import { Answer } from "./Answer";
import { DEMO_FILE, UPLOAD_LINK } from "./demo";

export function Hero() {
  return (
    <section
      id="demo"
      className="overflow-hidden border-b border-border lg:h-[min(calc(100dvh-4rem),50rem)] lg:min-h-[39rem]"
    >
      <div className="mx-auto grid h-full max-w-7xl gap-12 px-4 pt-14 sm:px-6 lg:grid-cols-[1.05fr_1fr] lg:gap-16 lg:px-8 lg:pt-0">
        <div className="lg:self-center lg:pb-10">
          <h1 className="text-5xl font-semibold leading-[1.02] tracking-[-0.035em] sm:text-6xl xl:text-7xl">
            Answers that show their page.
          </h1>
          <p className="mt-6 max-w-[42ch] text-lg leading-relaxed text-muted-foreground">
            Ask questions about your PDF, Word and text files. Every answer
            links to the passage it came from.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link
              href="/sign-up"
              className={buttonVariants({ variant: "primary", size: "lg" })}
            >
              Get started
            </Link>
            <Link
              href="#how-it-works"
              className={buttonVariants({ size: "lg" })}
            >
              See how it works
            </Link>
          </div>
        </div>

        {/* The page runs off the bottom edge, and the answer sits under the
            passage that it cites */}
        <div className="relative mx-auto aspect-[5/7] w-full max-w-[34rem] lg:mr-0 lg:aspect-auto lg:h-full">
          <PageSheet
            page={UPLOAD_LINK.page}
            marks={UPLOAD_LINK.marks}
            sweep
            priority
            alt="Page 3 of the document, with the cited sentence marked"
            sizes="(min-width: 1600px) 48rem, (min-width: 640px) 32rem, 85vw"
            className="absolute right-0 top-0 w-[92%] lg:top-10"
          />
          <div className="absolute bottom-6 left-0 w-[82%] max-w-sm lg:bottom-8 border border-input bg-card p-4 sm:p-5">
            <p className="text-sm text-muted-foreground">
              {UPLOAD_LINK.question}
            </p>
            <div className="mt-2 text-lg font-medium leading-snug">
              <Answer demo={UPLOAD_LINK} />
            </div>
            <p className="mt-3 border-t border-border pt-3 font-mono text-xs text-muted-foreground">
              {DEMO_FILE}, page {UPLOAD_LINK.page}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
