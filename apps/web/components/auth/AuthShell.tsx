import React from "react";
import Link from "next/link";
import { Logo } from "@/components/ui/Logo";
import { PageSheet } from "@/components/ui/PageSheet";

// "A chunk therefore never spans two pages and its page number is the position
// of the page in the PDF."
const MARKS = [
  [34.49, 31.67, 51.33, 2.19],
  [9.8, 34.06, 53.21, 2.19],
];

/** The form, next to a page of a document with a cited passage marked. */
export function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh bg-background lg:grid-cols-2">
      <main className="flex flex-col px-4 py-6 sm:px-8">
        <Link href="/" className="self-start rounded">
          <Logo />
        </Link>
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">
          {children}
        </div>
      </main>

      <aside className="relative hidden overflow-hidden border-l bg-muted lg:block">
        <div className="absolute inset-x-0 top-0 px-12 pt-20 xl:px-20">
          <p className="max-w-[18ch] text-3xl leading-tight font-semibold tracking-tight text-balance xl:text-4xl">
            Every answer opens the page it came from.
          </p>
          <PageSheet
            page={5}
            marks={MARKS}
            sweep
            sizes="(min-width: 1024px) 45vw, 1px"
            className="mt-12 max-w-2xl"
          />
        </div>
      </aside>
    </div>
  );
}
