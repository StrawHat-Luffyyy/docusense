"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { Database } from "lucide-react";
import { DOCS_URL } from "./links";

export function Header() {
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const handleScroll = () => {
      setScrolled(window.scrollY > 20);
    };
    window.addEventListener("scroll", handleScroll);
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  return (
    <header
      className={`fixed top-0 w-full z-50 font-sans transition-all duration-300 ${
        scrolled
          ? "border-b border-zinc-200/50 bg-white/70 backdrop-blur-xl dark:border-zinc-800/80 dark:bg-zinc-950/70"
          : "bg-transparent border-transparent"
      }`}
    >
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-8">
          <Link href="/" className="flex items-center gap-2 group">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-500/10 group-hover:bg-indigo-500/20 transition-colors">
              <Database className="h-5 w-5 text-indigo-600 dark:text-indigo-500 transition-transform group-hover:scale-110" />
            </div>
            <span className="text-xl font-bold text-zinc-900 dark:text-white tracking-tight">
              DocuSense
            </span>
          </Link>

          <nav className="hidden md:flex items-center gap-6">
            <Link
              href="#product"
              className="text-sm font-medium text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white transition-colors"
            >
              Product
            </Link>
            <Link
              href="#how-it-works"
              className="text-sm font-medium text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white transition-colors"
            >
              How it works
            </Link>
            <Link
              href="#sources"
              className="text-sm font-medium text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white transition-colors"
            >
              Sources
            </Link>
            <Link
              href={DOCS_URL}
              className="text-sm font-medium text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white transition-colors"
            >
              Docs
            </Link>
          </nav>
        </div>

        <div className="flex items-center gap-4 sm:gap-6 whitespace-nowrap">
          <Link
            href="/sign-in"
            className="text-sm font-medium text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white transition-colors"
          >
            Sign in
          </Link>
          <Link
            href="/sign-up"
            className="relative overflow-hidden rounded-lg bg-zinc-900 dark:bg-white px-4 py-2 text-sm font-medium text-white dark:text-zinc-900 transition-all hover:bg-zinc-800 dark:hover:bg-zinc-100"
          >
            Get started
          </Link>
        </div>
      </div>
    </header>
  );
}
