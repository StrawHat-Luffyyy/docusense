"use client";

import React, { useState, useEffect, useRef } from "react";
import {
  Search,
  BrainCircuit,
  ShieldCheck,
  Database,
  FileText,
  CheckCircle2,
  FileSearch,
  UploadCloud,
  Cpu,
  Layers,
  MessageSquare,
  Link as LinkIcon,
} from "lucide-react";
import { usePrefersReducedMotion } from "./usePrefersReducedMotion";

const capabilities = [
  {
    id: "search",
    title: "Search",
    description:
      "Find passages by what they mean, not only by the exact words they use.",
    icon: Search,
  },
  {
    id: "understand",
    title: "Understand",
    description:
      "Ask a question in plain language and get one answer drawn from several documents.",
    icon: BrainCircuit,
  },
  {
    id: "verify",
    title: "Verify",
    description:
      "Answers list the passages they used, with the document and page, so you can check them yourself.",
    icon: ShieldCheck,
  },
];

const sources = [
  {
    doc: "Q3 Security Guidelines.pdf",
    page: 14,
    passage:
      "Administrative systems must enforce multi-factor authentication (MFA) across all regions by the end of Q3 to comply with the updated internal security policy framework.",
  },
  {
    doc: "Incident Response Runbook.pdf",
    page: 6,
    passage:
      "The primary incident response procedure begins with immediate isolation of affected systems, followed by notification to the security operations center.",
  },
  {
    doc: "Infrastructure Handbook.pdf",
    page: 23,
    passage:
      "Access reviews for production services will move to a quarterly schedule starting in Q3.",
  },
  {
    doc: "Access Control Policy.pdf",
    page: 3,
    passage:
      "Access is granted for the shortest time needed and is removed when a person changes role.",
  },
];

export function Features() {
  const [activeTab, setActiveTab] = useState("search");
  const [sequenceStep, setPipelineStep] = useState(0);
  const [pipelineVisible, setPipelineVisible] = useState(false);
  const [activeSource, setActiveSource] = useState(0);
  const pipelineRef = useRef<HTMLDivElement>(null);
  const reducedMotion = usePrefersReducedMotion();
  // Without motion, show the finished pipeline
  const pipelineStep = reducedMotion ? 6 : sequenceStep;

  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setPipelineVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.3 },
    );
    if (pipelineRef.current) observer.observe(pipelineRef.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!pipelineVisible || reducedMotion || sequenceStep >= 6) return;
    const timer = setTimeout(() => setPipelineStep((s) => s + 1), 500);
    return () => clearTimeout(timer);
  }, [pipelineVisible, reducedMotion, sequenceStep]);

  const pipelineStages = [
    { id: 1, name: "Upload", icon: UploadCloud },
    { id: 2, name: "Process", icon: Cpu },
    { id: 3, name: "Index", icon: Layers },
    { id: 4, name: "Retrieve", icon: FileSearch },
    { id: 5, name: "Answer", icon: MessageSquare },
    { id: 6, name: "Cite", icon: LinkIcon },
  ];

  return (
    <section
      id="product"
      className="py-24 sm:py-32 bg-white dark:bg-zinc-950 font-sans relative"
    >
      {/* Workflow Pipeline Section */}
      <div
        className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 relative z-10 mb-32"
        ref={pipelineRef}
      >
        <div className="mx-auto max-w-2xl text-center mb-16">
          <h2 className="text-sm font-semibold tracking-widest uppercase text-zinc-500 dark:text-zinc-400">
            Document Pipeline
          </h2>
          <p className="mt-2 text-3xl font-semibold tracking-tight text-zinc-900 dark:text-white">
            From uploaded files to cited answers
          </p>
        </div>

        <div className="max-w-4xl mx-auto">
          <div className="relative">
            {/* Connecting line */}
            <div className="absolute top-1/2 left-0 w-full h-[2px] bg-zinc-100 dark:bg-zinc-800 -translate-y-1/2 rounded-full overflow-hidden">
              <div
                className="h-full bg-indigo-500 transition-all duration-500 ease-out"
                style={{
                  width: `${(Math.max(0, pipelineStep - 1) / 5) * 100}%`,
                }}
              />
            </div>

            {/* Stages */}
            <div className="relative flex justify-between">
              {pipelineStages.map((stage) => {
                const isActive = pipelineStep >= stage.id;
                const isCurrent = pipelineStep === stage.id;

                return (
                  <div
                    key={stage.id}
                    className="flex flex-col items-center gap-3 bg-white dark:bg-zinc-950 px-0.5 sm:px-2"
                  >
                    <div
                      className={`w-10 h-10 rounded-full flex items-center justify-center border-2 transition-all duration-500 z-10 bg-white dark:bg-zinc-950
                        ${isActive ? "border-indigo-500 text-indigo-500" : "border-zinc-200 dark:border-zinc-800 text-zinc-400"}
                        ${isCurrent ? "scale-110 shadow-[0_0_15px_rgba(99,102,241,0.5)]" : "scale-100"}
                      `}
                    >
                      <stage.icon
                        className={`w-4 h-4 ${isActive ? "text-indigo-600 dark:text-indigo-400" : "text-zinc-400"}`}
                      />
                    </div>
                    <span
                      className={`text-[10px] sm:text-xs font-semibold uppercase sm:tracking-wider transition-colors duration-300
                      ${isActive ? "text-zinc-900 dark:text-zinc-200" : "text-zinc-400 dark:text-zinc-600"}
                    `}
                    >
                      {stage.name}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="mt-12 max-w-2xl mx-auto bg-zinc-50 dark:bg-zinc-900/50 rounded-lg p-6 border border-zinc-200 dark:border-zinc-800 font-mono text-xs sm:text-sm whitespace-nowrap text-zinc-600 dark:text-zinc-400 shadow-inner overflow-hidden h-48 relative">
            <div
              className="absolute top-0 left-0 w-full h-full p-6 flex flex-col gap-2 transition-transform duration-500"
              style={{
                transform: `translateY(-${Math.max(0, pipelineStep - 3) * 32}px)`,
              }}
            >
              <div className="h-6 flex items-center">
                <span className="text-zinc-400 w-20 sm:w-24 shrink-0">
                  status:
                </span>{" "}
                waiting for documents...
              </div>
              <div
                className="h-6 flex items-center opacity-0 animate-[fadeIn_0.3s_forwards] motion-reduce:animate-none motion-reduce:opacity-100"
                style={{ animationDelay: "0.5s" }}
              >
                <span className="text-zinc-400 w-20 sm:w-24 shrink-0">
                  uploading:
                </span>{" "}
                3 files (14.2 MB)
              </div>
              <div
                className="h-6 flex items-center opacity-0 animate-[fadeIn_0.3s_forwards] motion-reduce:animate-none motion-reduce:opacity-100"
                style={{ animationDelay: "1.0s" }}
              >
                <span className="text-zinc-400 w-20 sm:w-24 shrink-0">
                  processing:
                </span>{" "}
                extracting text...
              </div>
              <div
                className="h-6 flex items-center opacity-0 animate-[fadeIn_0.3s_forwards] motion-reduce:animate-none motion-reduce:opacity-100"
                style={{ animationDelay: "1.5s" }}
              >
                <span className="text-emerald-500 w-20 sm:w-24 shrink-0">
                  indexing:
                </span>{" "}
                generated 4,821 embeddings
              </div>
              <div
                className="h-6 flex items-center opacity-0 animate-[fadeIn_0.3s_forwards] motion-reduce:animate-none motion-reduce:opacity-100"
                style={{ animationDelay: "2.0s" }}
              >
                <span className="text-indigo-400 w-20 sm:w-24 shrink-0">
                  query:
                </span>{" "}
                &quot;incident response procedure&quot;
              </div>
              <div
                className="h-6 flex items-center opacity-0 animate-[fadeIn_0.3s_forwards] motion-reduce:animate-none motion-reduce:opacity-100"
                style={{ animationDelay: "2.5s" }}
              >
                <span className="text-emerald-500 w-20 sm:w-24 shrink-0">
                  retrieved:
                </span>{" "}
                3 best passages
              </div>
              <div
                className="h-6 flex items-center opacity-0 animate-[fadeIn_0.3s_forwards] motion-reduce:animate-none motion-reduce:opacity-100"
                style={{ animationDelay: "3.0s" }}
              >
                <span className="text-indigo-400 w-20 sm:w-24 shrink-0">
                  generating:
                </span>{" "}
                writing the answer...
              </div>
            </div>

            {/* Gradient fade out at bottom */}
            <div className="absolute bottom-0 left-0 w-full h-12 bg-gradient-to-t from-zinc-50 dark:from-zinc-900/50 to-transparent pointer-events-none" />
          </div>
        </div>
      </div>

      {/* Capabilities Section */}
      <div
        id="how-it-works"
        className="scroll-mt-16 mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 relative z-10 pt-16 border-t border-zinc-200 dark:border-zinc-800/50"
      >
        <div className="mx-auto max-w-2xl text-center mb-16">
          <h2 className="text-sm font-semibold tracking-widest uppercase text-zinc-500 dark:text-zinc-400">
            Core Capabilities
          </h2>
          <p className="mt-2 text-3xl font-semibold tracking-tight text-zinc-900 dark:text-white">
            Intelligence built for your documents
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-8 items-start">
          <div className="lg:col-span-4 flex flex-col gap-2">
            {capabilities.map((cap) => (
              <button
                key={cap.id}
                type="button"
                aria-pressed={activeTab === cap.id}
                onClick={() => setActiveTab(cap.id)}
                className={`text-left p-6 rounded-xl border transition-all duration-200 ${
                  activeTab === cap.id
                    ? "bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-700 shadow-md"
                    : "bg-transparent border-transparent hover:bg-zinc-50 dark:hover:bg-zinc-900/50 hover:border-zinc-200 dark:hover:border-zinc-800"
                }`}
              >
                <div className="flex items-center gap-4 mb-3">
                  <div
                    className={`p-2 rounded-lg ${
                      activeTab === cap.id
                        ? "bg-indigo-50 dark:bg-indigo-500/10 text-indigo-600 dark:text-indigo-400"
                        : "bg-zinc-100 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400"
                    }`}
                  >
                    <cap.icon className="w-5 h-5" />
                  </div>
                  <h3
                    className={`text-lg font-semibold ${
                      activeTab === cap.id
                        ? "text-zinc-900 dark:text-white"
                        : "text-zinc-600 dark:text-zinc-400"
                    }`}
                  >
                    {cap.title}
                  </h3>
                </div>
                <p
                  className={`text-sm leading-relaxed ${
                    activeTab === cap.id
                      ? "text-zinc-600 dark:text-zinc-400"
                      : "text-zinc-500 dark:text-zinc-500"
                  }`}
                >
                  {cap.description}
                </p>
              </button>
            ))}
          </div>

          <div className="lg:col-span-8 grid min-h-[500px]">
            {/* Search Tab Preview */}
            <div
              className={`[grid-area:1/1] min-w-0 transition-[opacity,visibility] duration-300 ${activeTab === "search" ? "opacity-100" : "opacity-0 invisible"}`}
            >
              <div className="bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800 shadow-xl overflow-hidden h-full flex flex-col">
                <div className="p-4 border-b border-zinc-200 dark:border-zinc-800">
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
                    <input
                      type="text"
                      readOnly
                      aria-label="Example search"
                      value="incident response procedure"
                      className="w-full bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-lg pl-9 pr-4 py-2 text-sm text-zinc-900 dark:text-zinc-100 outline-none"
                    />
                  </div>
                </div>
                <div className="flex-1 p-6 bg-zinc-50 dark:bg-zinc-950/50 space-y-4">
                  <div className="text-xs font-semibold text-zinc-500 uppercase tracking-wider mb-2">
                    3 best passages
                  </div>

                  {[
                    {
                      doc: "Incident Response Runbook.pdf",
                      match: "98%",
                      text: "Section 4.1: The primary incident response procedure begins with immediate isolation of affected systems followed by notification to the security operations center...",
                    },
                    {
                      doc: "Security Operations Handbook.pdf",
                      match: "85%",
                      text: "In the event of a breach, follow the standard incident response guidelines outlined in appendix B, ensuring all steps are documented...",
                    },
                    {
                      doc: "Production Recovery Guide.pdf",
                      match: "72%",
                      text: "If the database is compromised, the incident response procedure dictates a full restoration from the last known good backup within 4 hours...",
                    },
                  ].map((res, i) => (
                    <div
                      key={i}
                      className="bg-white dark:bg-zinc-900 p-4 rounded-lg border border-zinc-200 dark:border-zinc-800 shadow-sm animate-fade-in-up"
                      style={{ animationDelay: `${i * 100}ms` }}
                    >
                      <div className="flex justify-between items-center mb-2">
                        <div className="flex items-center gap-2">
                          <FileText className="w-3.5 h-3.5 text-zinc-400" />
                          <span className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                            {res.doc}
                          </span>
                        </div>
                        <span className="text-xs font-mono text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950 px-2 py-0.5 rounded">
                          {res.match}
                        </span>
                      </div>
                      <p className="text-sm text-zinc-600 dark:text-zinc-400 line-clamp-2">
                        {res.text}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Understand Tab Preview */}
            <div
              className={`[grid-area:1/1] min-w-0 transition-[opacity,visibility] duration-300 ${activeTab === "understand" ? "opacity-100" : "opacity-0 invisible"}`}
            >
              <div className="bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800 shadow-xl overflow-hidden h-full flex flex-col">
                <div className="p-6 flex-1 flex flex-col gap-6">
                  <div className="bg-zinc-100 dark:bg-zinc-800 p-4 rounded-xl rounded-tr-sm self-end max-w-[80%] text-sm text-zinc-900 dark:text-zinc-100">
                    Summarize the differences between our SOC2 compliance
                    requirements and ISO27001 guidelines based on our internal
                    policies.
                  </div>

                  <div className="flex gap-4">
                    <div className="w-8 h-8 rounded-full bg-zinc-900 dark:bg-white flex items-center justify-center shrink-0">
                      <Database className="w-4 h-4 text-white dark:text-zinc-900" />
                    </div>
                    <div className="flex-1 space-y-4">
                      <div className="flex items-center gap-2 text-xs font-medium text-indigo-600 dark:text-indigo-400 mb-2">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Read 3
                        documents
                      </div>
                      <div className="text-sm text-zinc-800 dark:text-zinc-200 space-y-3">
                        <p>
                          Based on our internal documents, the key differences
                          in our implementation are:
                        </p>
                        <p>
                          <strong>1. Access Control:</strong> Our SOC2 policy
                          (Q3 Guidelines) requires quarterly access reviews,
                          whereas our ISO27001 implementation requires monthly
                          reviews for critical systems.
                        </p>
                        <p>
                          <strong>2. Incident Reporting:</strong> SOC2 requires
                          reporting breaches to customers within 24 hours. Our
                          ISO27001 policy emphasizes internal stakeholder
                          notification within 12 hours first.
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Verify Tab Preview */}
            <div
              className={`[grid-area:1/1] min-w-0 transition-[opacity,visibility] duration-300 ${activeTab === "verify" ? "opacity-100" : "opacity-0 invisible"}`}
            >
              <div className="bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800 shadow-xl overflow-hidden h-full flex flex-col sm:flex-row">
                {/* Main panel */}
                <div className="flex-1 p-6 flex flex-col">
                  <div className="text-sm text-zinc-800 dark:text-zinc-200 leading-relaxed bg-zinc-50 dark:bg-zinc-950 p-4 rounded-lg border border-zinc-200 dark:border-zinc-800">
                    The incident response procedure mandates that all critical
                    services must be restored within 4 hours
                    <span className="inline-flex items-center justify-center ml-1 w-4 h-4 rounded-sm bg-indigo-50 dark:bg-indigo-900/30 border border-indigo-200 dark:border-indigo-800 text-[9px] font-mono text-indigo-600 dark:text-indigo-400 shadow-[0_0_0_2px_rgba(99,102,241,0.2)]">
                      1
                    </span>
                    . Any breach involving PII requires legal notification
                    immediately
                    <span className="inline-flex items-center justify-center ml-1 w-4 h-4 rounded-sm bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-[9px] font-mono text-zinc-500">
                      2
                    </span>
                    .
                  </div>
                </div>

                {/* Document preview panel */}
                <div className="w-full sm:w-64 border-t sm:border-t-0 sm:border-l border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/50 flex flex-col relative overflow-hidden">
                  <div className="absolute left-0 top-12 w-full h-[1px] bg-indigo-500 shadow-[0_0_8px_rgba(99,102,241,0.8)] z-10"></div>
                  <div className="p-3 border-b border-zinc-200 dark:border-zinc-800">
                    <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-2 truncate">
                      <FileText className="w-3.5 h-3.5 text-indigo-500" />
                      Production Recovery Guide.pdf
                    </div>
                  </div>
                  <div className="flex-1 p-4 overflow-y-auto relative">
                    <div className="bg-white dark:bg-zinc-900 p-4 rounded border border-zinc-200 dark:border-zinc-800 shadow-sm text-[10px] text-zinc-400 font-serif leading-relaxed space-y-3">
                      <div className="w-full h-2 bg-zinc-100 dark:bg-zinc-800 rounded"></div>
                      <div className="w-3/4 h-2 bg-zinc-100 dark:bg-zinc-800 rounded"></div>

                      <div className="bg-indigo-50 dark:bg-indigo-500/10 border-l-2 border-indigo-500 pl-2 py-1 my-2 text-zinc-900 dark:text-zinc-300">
                        &quot;In the event of a catastrophic failure, the
                        incident response procedure dictates a full restoration
                        from the last known good backup within 4 hours to
                        minimize customer impact.&quot;
                      </div>

                      <div className="w-5/6 h-2 bg-zinc-100 dark:bg-zinc-800 rounded"></div>
                      <div className="w-full h-2 bg-zinc-100 dark:bg-zinc-800 rounded"></div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Document Explorer Section */}
      <div
        className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 relative z-10 pt-32 pb-16"
        id="sources"
      >
        <div className="mx-auto max-w-2xl text-center mb-16">
          <h2 className="text-sm font-semibold tracking-widest uppercase text-zinc-500 dark:text-zinc-400">
            Sources
          </h2>
          <p className="mt-2 text-3xl font-semibold tracking-tight text-zinc-900 dark:text-white">
            See the passages behind an answer
          </p>
        </div>

        <div className="max-w-5xl mx-auto bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800 shadow-xl overflow-hidden flex flex-col md:flex-row min-h-[500px]">
          {/* Left: Document List */}
          <div className="w-full md:w-80 border-b md:border-b-0 md:border-r border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/50 flex flex-col">
            <div className="p-4 border-b border-zinc-200 dark:border-zinc-800">
              <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Source Documents
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-2 space-y-1">
              {sources.map(({ doc }, idx) => (
                <button
                  key={doc}
                  type="button"
                  aria-pressed={idx === activeSource}
                  onClick={() => setActiveSource(idx)}
                  className={`w-full text-left px-3 py-2.5 rounded-lg flex items-center gap-3 text-sm transition-colors ${
                    idx === activeSource
                      ? "bg-indigo-50 dark:bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 font-medium"
                      : "text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800/50"
                  }`}
                >
                  <FileText
                    className={`w-4 h-4 ${idx === activeSource ? "text-indigo-500" : "text-zinc-400"}`}
                  />
                  <span className="truncate">{doc}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Right: Document Viewer */}
          <div className="flex-1 min-w-0 bg-white dark:bg-zinc-900 p-5 sm:p-8 flex flex-col relative">
            <div className="flex items-center justify-between gap-4 mb-8 border-b border-zinc-100 dark:border-zinc-800 pb-4">
              <div className="min-w-0 truncate text-base sm:text-lg font-semibold text-zinc-900 dark:text-zinc-100">
                {sources[activeSource].doc}
              </div>
              <div className="shrink-0 text-xs font-mono text-zinc-400 bg-zinc-100 dark:bg-zinc-800 px-2 py-1 rounded">
                Page {sources[activeSource].page}
              </div>
            </div>

            <div className="flex-1 max-w-2xl mx-auto w-full font-serif text-zinc-800 dark:text-zinc-300 leading-loose space-y-6">
              <div className="w-full h-3 bg-zinc-100 dark:bg-zinc-800 rounded"></div>
              <div className="w-full h-3 bg-zinc-100 dark:bg-zinc-800 rounded"></div>
              <div className="w-3/4 h-3 bg-zinc-100 dark:bg-zinc-800 rounded"></div>

              <div className="my-8 p-4 bg-indigo-50/50 dark:bg-indigo-500/5 border-l-2 border-indigo-500 text-zinc-900 dark:text-zinc-200">
                &quot;{sources[activeSource].passage}&quot;
              </div>

              <div className="w-full h-3 bg-zinc-100 dark:bg-zinc-800 rounded"></div>
              <div className="w-full h-3 bg-zinc-100 dark:bg-zinc-800 rounded"></div>
              <div className="w-5/6 h-3 bg-zinc-100 dark:bg-zinc-800 rounded"></div>
            </div>
          </div>
        </div>
      </div>

      <style
        dangerouslySetInnerHTML={{
          __html: `
        @keyframes fadeIn {
          from { opacity: 0; transform: translateY(5px); }
          to { opacity: 1; transform: translateY(0); }
        }
      `,
        }}
      />
    </section>
  );
}
