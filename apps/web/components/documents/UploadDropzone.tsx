"use client";

import React, { useState } from "react";
import {
  ErrorCode,
  useDropzone,
  type FileRejection,
} from "react-dropzone";
import {
  AlertCircle,
  CheckCircle,
  Cpu,
  Database,
  Loader2,
  UploadCloud,
  XCircle,
} from "lucide-react";
import type { UploadView } from "@/hooks/useDocumentUpload";
import { formatBytes } from "@/lib/format";

const MAX_FILE_BYTES = 50 * 1024 * 1024;

const STAGES = [
  { icon: UploadCloud, label: "Uploading", phase: "uploading" },
  { icon: Database, label: "Reading and indexing", phase: "processing" },
  { icon: CheckCircle, label: "Ready", phase: "ready" },
];

function describeRejection(rejections: FileRejection[]): string {
  if (rejections.length > 1) return "Upload one file at a time.";
  const { file, errors } = rejections[0];
  switch (errors[0].code) {
    case ErrorCode.FileInvalidType:
      return `${file.name} is not a PDF. Only PDF files are supported.`;
    case ErrorCode.FileTooLarge:
      return `${file.name} is ${formatBytes(file.size)}. The limit is ${formatBytes(MAX_FILE_BYTES)}.`;
    case ErrorCode.FileTooSmall:
      return `${file.name} is empty.`;
    default:
      return `${file.name} can't be uploaded.`;
  }
}

export function UploadDropzone({
  view,
  onUpload,
  onReset,
}: {
  view: UploadView;
  onUpload: (file: File) => void;
  onReset: () => void;
}) {
  const [rejection, setRejection] = useState<string | null>(null);
  const isIdle = view.phase === "idle";

  const { getRootProps, getInputProps, isDragActive, open } = useDropzone({
    onDropAccepted: ([file]) => {
      setRejection(null);
      onUpload(file);
    },
    onDropRejected: (rejections) => setRejection(describeRejection(rejections)),
    accept: { "application/pdf": [".pdf"] },
    multiple: false,
    minSize: 1,
    maxSize: MAX_FILE_BYTES,
    disabled: !isIdle,
    // The button inside is the keyboard target
    noKeyboard: true,
  });

  return (
    <div
      {...getRootProps()}
      className={`relative flex flex-col items-center justify-center w-full min-h-90 py-10 rounded-3xl border border-zinc-800 bg-zinc-950 text-zinc-300 transition-all ${
        isIdle ? "cursor-pointer" : ""
      } ${isDragActive ? "border-zinc-500 bg-zinc-900" : "hover:border-zinc-700"}`}
    >
      <input {...getInputProps({ "aria-label": "PDF file" })} />

      {view.phase === "idle" && (
        <IdleView rejection={rejection} onBrowse={open} />
      )}

      {(view.phase === "uploading" || view.phase === "processing") && (
        <ProgressView view={view} />
      )}

      {view.phase === "ready" && (
        <ResultView
          icon={<CheckCircle className="w-12 h-12 text-green-500 mb-4" />}
          title="Document ready"
          text={`You can now ask questions about ${view.filename}.`}
          action="Upload another file"
          onAction={onReset}
        />
      )}

      {view.phase === "failed" && (
        <ResultView
          icon={<XCircle className="w-12 h-12 text-red-500 mb-4" />}
          title={`Couldn't add ${view.filename}`}
          text={view.error}
          action="Choose a file"
          onAction={onReset}
        />
      )}
    </div>
  );
}

function IdleView({
  rejection,
  onBrowse,
}: {
  rejection: string | null;
  onBrowse: () => void;
}) {
  return (
    <div className="flex flex-col items-center text-center px-8">
      <div className="flex items-center justify-center w-16 h-16 rounded-2xl bg-zinc-900 border border-zinc-800 mb-6">
        <UploadCloud className="w-7 h-7 text-zinc-400" />
      </div>

      <h3 className="text-xl font-semibold">Drop a document here</h3>

      <p className="mt-3 text-sm text-zinc-400 max-w-md">
        Upload a PDF file to your organization&apos;s knowledge base.
      </p>

      {rejection && (
        <p
          role="alert"
          className="mt-4 flex items-start gap-2 text-sm text-red-400 text-left break-words"
        >
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          <span className="min-w-0 break-words">{rejection}</span>
        </p>
      )}

      <div className="mt-6">
        <button
          type="button"
          onClick={(e) => {
            // The whole drop area also opens the file picker
            e.stopPropagation();
            onBrowse();
          }}
          className="rounded-xl border border-zinc-700 px-4 py-2 text-sm hover:bg-zinc-900"
        >
          Browse files
        </button>
      </div>

      {/* Supported formats & processing info */}
      <div className="mt-6 space-y-3 w-full max-w-sm">
        <div className="flex items-center justify-between text-xs text-zinc-500 px-3 py-2 rounded-lg bg-zinc-900/50 border border-zinc-800/50">
          <span>Supported Formats</span>
          <span className="font-mono font-medium text-zinc-400">PDF</span>
        </div>
        <div className="flex items-center justify-between text-xs text-zinc-500 px-3 py-2 rounded-lg bg-zinc-900/50 border border-zinc-800/50">
          <span>Maximum File Size</span>
          <span className="font-mono font-medium text-zinc-400">
            {formatBytes(MAX_FILE_BYTES)}
          </span>
        </div>
      </div>

      <div className="mt-4 text-left w-full max-w-sm">
        <p className="text-[10px] text-zinc-500 uppercase tracking-wider font-semibold mb-2 px-1">
          Automatic Processing
        </p>
        <div className="flex flex-wrap gap-1.5">
          {[
            "Text Extraction",
            "Semantic Chunking",
            "Embedding Generation",
            "Vector Indexing",
          ].map((step) => (
            <span
              key={step}
              className="text-[10px] text-zinc-500 px-2 py-1 rounded-md bg-zinc-900/50 border border-zinc-800/50"
            >
              {step}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

function ProgressView({
  view,
}: {
  view: Extract<UploadView, { phase: "uploading" | "processing" }>;
}) {
  const isUploading = view.phase === "uploading";
  const activeStage = STAGES.findIndex((s) => s.phase === view.phase);

  return (
    <div className="w-full max-w-md px-8">
      <div className="flex flex-col items-center text-center mb-6">
        <Cpu className="w-8 h-8 text-zinc-400 mb-4 animate-pulse" />
        <h3 className="font-medium" role="status">
          {isUploading ? "Uploading document..." : "Processing document..."}
        </h3>
        <p className="text-sm text-zinc-500 mt-1 max-w-full break-words">
          {isUploading || !view.isStatusUnknown
            ? view.filename
            : "Can't check the progress right now. Still trying."}
        </p>
      </div>

      <div className="space-y-1">
        {STAGES.map((stage, i) => {
          const Icon = stage.icon;
          const isActive = i === activeStage;
          const isComplete = i < activeStage;

          return (
            <div
              key={stage.phase}
              aria-current={isActive ? "step" : undefined}
              className={`flex items-center gap-3 px-3 py-2 rounded-lg transition-colors ${
                isActive
                  ? "bg-zinc-800/50 border border-zinc-700"
                  : isComplete
                    ? "opacity-60"
                    : "opacity-30"
              }`}
            >
              {isComplete ? (
                <CheckCircle className="w-4 h-4 text-green-500 shrink-0" />
              ) : isActive ? (
                <Loader2 className="w-4 h-4 text-zinc-300 animate-spin shrink-0" />
              ) : (
                <Icon className="w-4 h-4 text-zinc-600 shrink-0" />
              )}
              <span
                className={`text-sm ${isActive ? "text-zinc-200 font-medium" : "text-zinc-500"}`}
              >
                {stage.label}
              </span>
            </div>
          );
        })}
      </div>

      {isUploading ? (
        <div className="w-full mt-4">
          <div
            role="progressbar"
            aria-label="Upload progress"
            aria-valuenow={view.progress}
            aria-valuemin={0}
            aria-valuemax={100}
            className="h-1.5 rounded-full bg-zinc-900 overflow-hidden"
          >
            <div
              className="h-full bg-zinc-200 transition-all"
              style={{ width: `${view.progress}%` }}
            />
          </div>
          <p className="mt-2 text-center text-sm text-zinc-400">
            {view.progress}%
          </p>
        </div>
      ) : (
        <p className="mt-4 text-center text-xs text-zinc-500">
          You can close this window. Processing continues on the server.
        </p>
      )}
    </div>
  );
}

function ResultView({
  icon,
  title,
  text,
  action,
  onAction,
}: {
  icon: React.ReactNode;
  title: string;
  text: string;
  action: string;
  onAction: () => void;
}) {
  return (
    <div
      role="status"
      className="flex flex-col items-center text-center px-8 max-w-full"
    >
      {icon}
      <h3 className="font-medium max-w-full break-words">{title}</h3>
      <p className="text-sm text-zinc-500 mt-2 max-w-full break-words">
        {text}
      </p>
      <button
        type="button"
        onClick={onAction}
        className="mt-6 text-sm text-zinc-400 hover:text-zinc-200"
      >
        {action}
      </button>
    </div>
  );
}
