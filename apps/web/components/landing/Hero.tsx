"use client";

import React, { useState, useEffect, useRef } from "react";
import Link from "next/link";
import {
  Database,
  Search,
  FileText,
  Lock,
  CheckCircle2,
  ChevronRight,
  FileSearch,
} from "lucide-react";

export function Hero() {
  const [step, setStep] = useState(0);
  const [mousePos, setMousePos] = useState({ x: 0, y: 0 });
  const [hoveredCitation, setHoveredCitation] = useState<string | null>(null);
  const [activeCitation, setActiveCitation] = useState<string | null>(null);
  const demoRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Sequence timing
    const timers = [
      setTimeout(() => setStep(1), 1000), // Show query
      setTimeout(() => setStep(2), 2500), // Searching status
      setTimeout(() => setStep(3), 4000), // Show retrieved documents
      setTimeout(() => setStep(4), 5500), // Streaming answer
      setTimeout(() => setStep(5), 8000), // Done
    ];
    return () => timers.forEach(clearTimeout);
  }, []);

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!demoRef.current) return;
    const rect = demoRef.current.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width - 0.5;
    const y = (e.clientY - rect.top) / rect.height - 0.5;
    setMousePos({ x, y });
  };

  const handleMouseLeave = () => {
    setMousePos({ x: 0, y: 0 });
  };

  const transformStyle = {
    transform: `perspective(1000px) rotateX(${mousePos.y * -4}deg) rotateY(${mousePos.x * 4}deg) scale3d(1.02, 1.02, 1.02)`,
    transition: "transform 0.1s ease-out",
  };

  return (
    <section className="relative overflow-hidden pt-24 pb-16 lg:pt-32 lg:pb-24 font-sans bg-zinc-50 dark:bg-zinc-950">
      <div className="absolute inset-0 bg-[linear-gradient(to_right,#80808012_1px,transparent_1px),linear-gradient(to_bottom,#80808012_1px,transparent_1px)] bg-[size:32px_32px] [mask-image:radial-gradient(ellipse_60%_50%_at_50%_0%,#000_70%,transparent_100%)]" />

      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 relative z-10">
        <div className="text-center max-w-3xl mx-auto">
          <div className="inline-flex items-center gap-2 rounded-full border border-zinc-200 dark:border-zinc-800 bg-white/50 dark:bg-zinc-900/50 px-3 py-1 text-xs font-semibold text-zinc-900 dark:text-zinc-300 mb-6 uppercase tracking-widest backdrop-blur-sm">
            Document Intelligence
          </div>

          <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl lg:text-6xl text-zinc-900 dark:text-white leading-[1.1]">
            Ask your documents anything.
          </h1>

          <p className="mt-6 text-lg leading-relaxed text-zinc-600 dark:text-zinc-400 max-w-2xl mx-auto">
            Search, reason over, and cite the knowledge already inside your
            organization.
          </p>

          <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-4">
            <Link
              href="/sign-up"
              className="flex items-center gap-2 rounded-lg bg-zinc-900 dark:bg-white px-6 py-2.5 text-sm font-medium text-white dark:text-zinc-900 transition-all hover:bg-zinc-800 dark:hover:bg-zinc-100 shadow-sm w-full sm:w-auto justify-center"
            >
              Get started
            </Link>
            <Link
              href="#demo"
              className="flex items-center justify-center gap-2 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 px-6 py-2.5 text-sm font-medium text-zinc-900 dark:text-white transition-colors hover:bg-zinc-50 dark:hover:bg-zinc-800 w-full sm:w-auto"
            >
              View demo
            </Link>
          </div>
        </div>

        {/* Interactive Product Demo */}
        <div
          className="mt-16 mx-auto max-w-5xl relative z-20 group"
          ref={demoRef}
          onMouseMove={handleMouseMove}
          onMouseLeave={handleMouseLeave}
        >
          <div
            className="rounded-xl bg-white dark:bg-zinc-900 shadow-2xl ring-1 ring-zinc-200 dark:ring-zinc-800 overflow-hidden relative transition-all duration-300 ease-out flex flex-col h-[600px]"
            style={transformStyle}
          >
            {/* Header */}
            <div className="flex h-12 items-center border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-950/50 px-4 gap-4">
              <div className="flex gap-1.5">
                <div className="h-2.5 w-2.5 rounded-full bg-zinc-300 dark:bg-zinc-700"></div>
                <div className="h-2.5 w-2.5 rounded-full bg-zinc-300 dark:bg-zinc-700"></div>
                <div className="h-2.5 w-2.5 rounded-full bg-zinc-300 dark:bg-zinc-700"></div>
              </div>
              <div className="flex-1 flex justify-center">
                <div className="h-6 w-64 rounded bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 flex items-center px-2 text-[10px] text-zinc-500 font-mono gap-2">
                  <Lock className="w-3 h-3" /> docusense.io/chat
                </div>
              </div>
            </div>

            <div className="flex flex-1 overflow-hidden">
              {/* Sidebar */}
              <div className="w-64 border-r border-zinc-200 dark:border-zinc-800 bg-zinc-50/30 dark:bg-zinc-950/30 p-4 flex flex-col gap-6">
                <div className="flex items-center gap-2 px-2 text-sm font-bold text-zinc-900 dark:text-white">
                  <Database className="h-4 w-4 text-indigo-500" /> DocuSense
                </div>
                <div className="space-y-1">
                  <div className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider mb-2 px-2">
                    Knowledge Base
                  </div>
                  <div className="flex items-center gap-2 px-2 py-1.5 rounded bg-indigo-50 dark:bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 text-sm font-medium">
                    <Search className="h-4 w-4" /> Search & Chat
                  </div>
                  <div className="flex items-center gap-2 px-2 py-1.5 rounded text-zinc-600 dark:text-zinc-400 text-sm">
                    <FileText className="h-4 w-4" /> Documents
                  </div>
                  <div className="flex items-center gap-2 px-2 py-1.5 rounded text-zinc-600 dark:text-zinc-400 text-sm">
                    <Users className="h-4 w-4" /> Collections
                  </div>
                </div>
              </div>

              {/* Main Content */}
              <div className="flex-1 flex flex-col relative bg-white dark:bg-zinc-900">
                <div className="flex-1 p-6 overflow-y-auto space-y-6 flex flex-col">
                  {/* User Query */}
                  <div
                    className={`flex justify-end transition-all duration-500 ${step >= 1 ? "opacity-100 translate-y-0" : "opacity-0 translate-y-4"}`}
                  >
                    <div className="bg-zinc-100 dark:bg-zinc-800 text-zinc-900 dark:text-white px-4 py-2.5 rounded-2xl rounded-tr-sm text-sm max-w-[80%] shadow-sm">
                      What are the key security requirements for Q3?
                    </div>
                  </div>

                  {/* Processing Status */}
                  <div
                    className={`transition-all duration-500 ${step === 2 ? "opacity-100" : "opacity-0 hidden"}`}
                  >
                    <div className="flex items-center gap-3 text-sm text-zinc-500 dark:text-zinc-400 font-mono">
                      <div className="w-4 h-4 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin" />
                      Searching 128 documents...
                    </div>
                  </div>

                  {/* Retrieval Results */}
                  <div
                    className={`transition-all duration-700 ${step >= 3 ? "opacity-100 translate-y-0" : "opacity-0 translate-y-4 hidden"}`}
                  >
                    <div className="flex items-start gap-4">
                      <div className="w-8 h-8 rounded-full bg-indigo-100 dark:bg-indigo-900/30 flex items-center justify-center flex-shrink-0 border border-indigo-200 dark:border-indigo-800/50">
                        <FileSearch className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                      </div>
                      <div className="flex-1 space-y-3 pt-1">
                        <div className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider">
                          Retrieved Context
                        </div>
                        <div className="grid grid-cols-2 gap-3 max-w-xl">
                          <div
                            className={`p-3 rounded-lg border transition-colors ${hoveredCitation === "doc1" || activeCitation === "doc1" ? "border-indigo-500 bg-indigo-50/50 dark:bg-indigo-500/10" : "border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/50"}`}
                          >
                            <div className="flex justify-between items-start mb-1">
                              <span className="text-xs font-medium text-zinc-900 dark:text-zinc-200 truncate pr-2">
                                Q3_Security_Guidelines.pdf
                              </span>
                              <span className="text-[10px] text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950 px-1.5 py-0.5 rounded font-mono font-medium">
                                94%
                              </span>
                            </div>
                            <div className="text-[10px] text-zinc-500 line-clamp-2">
                              &quot;Administrative systems must enforce
                              multi-factor authentication (MFA) across all
                              regions...&quot;
                            </div>
                          </div>
                          <div className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/50">
                            <div className="flex justify-between items-start mb-1">
                              <span className="text-xs font-medium text-zinc-900 dark:text-zinc-200 truncate pr-2">
                                Infrastructure_Handbook.pdf
                              </span>
                              <span className="text-[10px] text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950 px-1.5 py-0.5 rounded font-mono font-medium">
                                88%
                              </span>
                            </div>
                            <div className="text-[10px] text-zinc-500 line-clamp-2">
                              &quot;Access reviews for production services will
                              move to a quarterly schedule starting Q3...&quot;
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Streaming Answer */}
                  <div
                    className={`transition-all duration-700 ${step >= 4 ? "opacity-100 translate-y-0" : "opacity-0 translate-y-4 hidden"}`}
                  >
                    <div className="flex items-start gap-4">
                      <div className="w-8 h-8 rounded-full bg-zinc-900 dark:bg-white flex items-center justify-center flex-shrink-0">
                        <Database className="w-4 h-4 text-white dark:text-zinc-900" />
                      </div>
                      <div className="flex-1 space-y-4 pt-1">
                        <div className="text-sm text-zinc-800 dark:text-zinc-200 leading-relaxed">
                          The key security requirements for Q3 include:
                          <ul className="mt-3 space-y-2 list-disc pl-4 marker:text-zinc-400">
                            <li
                              className={`transition-opacity duration-300 ${step >= 4 ? "opacity-100" : "opacity-0"}`}
                            >
                              <strong>MFA for administrative accounts:</strong>{" "}
                              The organization requires multi-factor
                              authentication for all internal administrative
                              systems
                              <span
                                className="inline-flex items-center justify-center ml-1 w-4 h-4 rounded-sm bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-[9px] font-mono text-zinc-500 cursor-pointer hover:bg-indigo-50 dark:hover:bg-indigo-900/30 hover:text-indigo-600 dark:hover:text-indigo-400 hover:border-indigo-200 dark:hover:border-indigo-800 transition-colors"
                                onMouseEnter={() => setHoveredCitation("doc1")}
                                onMouseLeave={() => setHoveredCitation(null)}
                                onClick={() => setActiveCitation("doc1")}
                              >
                                1
                              </span>
                              .
                            </li>
                            <li
                              className={`transition-opacity duration-300 delay-500 ${step >= 4 ? "opacity-100" : "opacity-0"}`}
                            >
                              <strong>Quarterly access reviews:</strong> Access
                              to production services must be reviewed on a
                              quarterly basis.
                            </li>
                            <li
                              className={`transition-opacity duration-300 delay-1000 ${step >= 4 ? "opacity-100" : "opacity-0"}`}
                            >
                              <strong>Rotating production credentials:</strong>{" "}
                              All production database credentials must be
                              rotated.
                            </li>
                          </ul>
                        </div>

                        {step === 5 && (
                          <div className="flex gap-2 animate-fade-in text-[10px] text-zinc-400 pt-2 border-t border-zinc-100 dark:border-zinc-800/50">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Answer
                            generated using 2 verified sources
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Document Preview Panel (Slide in) */}
                <div
                  className={`absolute top-0 right-0 w-80 h-full bg-white dark:bg-zinc-900 border-l border-zinc-200 dark:border-zinc-800 shadow-2xl transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${activeCitation ? "translate-x-0" : "translate-x-full"}`}
                >
                  <div className="h-12 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between px-3 bg-zinc-50 dark:bg-zinc-950/50">
                    <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate flex items-center gap-2">
                      <FileText className="w-3.5 h-3.5 text-indigo-500" />
                      Q3_Security_Guidelines.pdf
                    </div>
                    <button
                      onClick={() => setActiveCitation(null)}
                      className="p-1 rounded-md hover:bg-zinc-200 dark:hover:bg-zinc-800 text-zinc-500"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="p-4 overflow-y-auto">
                    <div className="aspect-[3/4] bg-white border border-zinc-200 dark:border-zinc-800 shadow-sm rounded p-6">
                      <div className="w-full h-2 bg-zinc-100 dark:bg-zinc-800 rounded mb-4 w-3/4"></div>
                      <div className="w-full h-2 bg-zinc-100 dark:bg-zinc-800 rounded mb-2"></div>
                      <div className="w-full h-2 bg-zinc-100 dark:bg-zinc-800 rounded mb-2"></div>
                      <div className="w-full h-2 bg-zinc-100 dark:bg-zinc-800 rounded mb-6"></div>

                      <div className="bg-indigo-50/50 dark:bg-indigo-500/10 border-l-2 border-indigo-500 -ml-6 pl-5 py-2 pr-2 my-4">
                        <p className="text-[10px] text-zinc-900 dark:text-zinc-300 leading-relaxed font-serif">
                          &quot;Administrative systems must enforce multi-factor
                          authentication (MFA) across all regions by the end of
                          Q3 to comply with the updated internal security policy
                          framework.&quot;
                        </p>
                      </div>

                      <div className="w-full h-2 bg-zinc-100 dark:bg-zinc-800 rounded mb-2"></div>
                      <div className="w-full h-2 bg-zinc-100 dark:bg-zinc-800 rounded mb-2"></div>
                      <div className="w-full h-2 bg-zinc-100 dark:bg-zinc-800 rounded mb-2 w-5/6"></div>
                    </div>
                    <div className="text-center mt-3 text-[10px] text-zinc-400 font-mono">
                      Page 14 / 42
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

// Temporary icon stub since Users isn't imported from lucide-react in the original imports
function Users(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      {...props}
      xmlns="http://www.w3.org/2000/svg"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </svg>
  );
}
