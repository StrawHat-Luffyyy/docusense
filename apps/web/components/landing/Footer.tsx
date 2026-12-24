import React from "react";
import Link from "next/link";
import { Database } from "lucide-react";
import { DOCS_URL, ISSUES_URL } from "./links";

const columns = [
  {
    title: "Product",
    links: [
      { label: "Overview", href: "#product" },
      { label: "How it works", href: "#how-it-works" },
      { label: "Sources", href: "#sources" },
    ],
  },
  {
    title: "Resources",
    links: [
      { label: "Documentation", href: DOCS_URL },
      { label: "Report an issue", href: ISSUES_URL },
    ],
  },
];

export function Footer() {
  return (
    <footer className="border-t border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 font-sans">
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="xl:grid xl:grid-cols-4 xl:gap-8">
          <div className="space-y-6 xl:col-span-1">
            <Link href="/" className="flex items-center gap-2">
              <Database className="h-5 w-5 text-indigo-600 dark:text-indigo-500" />
              <span className="text-lg font-bold text-zinc-900 dark:text-white">
                DocuSense
              </span>
            </Link>
            <p className="text-sm leading-6 text-zinc-600 dark:text-zinc-400 max-w-xs">
              Search, question, and verify your organization&apos;s
              knowledge.
            </p>
          </div>

          <div className="mt-16 grid grid-cols-2 gap-8 xl:col-span-3 xl:mt-0">
            {columns.map((column) => (
              <div key={column.title}>
                <h3 className="text-sm font-semibold leading-6 text-zinc-900 dark:text-white">
                  {column.title}
                </h3>
                <ul role="list" className="mt-6 space-y-4">
                  {column.links.map((link) => (
                    <li key={link.label}>
                      <Link
                        href={link.href}
                        className="text-sm leading-6 text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white transition-colors"
                      >
                        {link.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-16 flex items-center justify-between border-t border-zinc-200 dark:border-zinc-800 pt-8 sm:mt-20">
          <p className="text-sm leading-5 text-zinc-500 dark:text-zinc-400">
            &copy; {new Date().getFullYear()} DocuSense
          </p>
        </div>
      </div>
    </footer>
  );
}
