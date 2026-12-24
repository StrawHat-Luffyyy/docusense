"use client";

import React, { useState } from "react";
import { ErrorCode, useDropzone, type FileRejection } from "react-dropzone";
import { AlertCircle, UploadCloud } from "lucide-react";
import {
  ACCEPTED_FILES,
  MAX_FILE_BYTES,
} from "@/components/documents/fileTypes";
import { formatBytes } from "@/lib/format";

const MAX_FILES = 10;
const MAX_MESSAGES = 5;

const DETAILS = [
  ["Supported Formats", "PDF, DOCX, TXT"],
  ["Maximum File Size", formatBytes(MAX_FILE_BYTES)],
  ["Files at Once", MAX_FILES],
];

function describeRejection({ file, errors }: FileRejection): string {
  switch (errors[0].code) {
    case ErrorCode.FileInvalidType:
      return `${file.name} is not supported. Choose PDF, Word (.docx) or text (.txt) files.`;
    case ErrorCode.FileTooLarge:
      return `${file.name} is ${formatBytes(file.size)}. The limit is ${formatBytes(MAX_FILE_BYTES)}.`;
    case ErrorCode.FileTooSmall:
      return `${file.name} is empty.`;
    default:
      return `${file.name} can't be uploaded.`;
  }
}

export function UploadDropzone({
  isCompact,
  activeCount,
  onUpload,
}: {
  /** Leaves room for the list of uploads. */
  isCompact: boolean;
  /** Files that are still on their way to the server. */
  activeCount: number;
  onUpload: (files: File[]) => void;
}) {
  const [problems, setProblems] = useState<string[]>([]);

  const { getRootProps, getInputProps, isDragActive, open } = useDropzone({
    onDrop: (accepted, rejections) => {
      const messages = rejections.slice(0, MAX_MESSAGES).map(describeRejection);
      if (rejections.length > MAX_MESSAGES) {
        messages.push(
          `${rejections.length - MAX_MESSAGES} more files can't be uploaded.`,
        );
      }
      if (accepted.length + activeCount > MAX_FILES) {
        messages.unshift(
          activeCount > 0
            ? `Up to ${MAX_FILES} files can upload at once, and ${activeCount} still are. Add fewer files or wait a moment.`
            : `You can add up to ${MAX_FILES} files at once. You chose ${accepted.length}.`,
        );
      } else if (accepted.length > 0) {
        onUpload(accepted);
      }
      setProblems(messages);
    },
    accept: ACCEPTED_FILES,
    minSize: 1,
    maxSize: MAX_FILE_BYTES,
    // The button inside is the keyboard target
    noKeyboard: true,
  });

  return (
    <div
      {...getRootProps()}
      className={`relative flex flex-col items-center justify-center w-full rounded-3xl border bg-zinc-950 text-zinc-300 text-center transition-all cursor-pointer px-4 sm:px-8 ${
        isCompact ? "py-6" : "min-h-90 py-10"
      } ${isDragActive ? "border-zinc-500 bg-zinc-900" : "border-zinc-800 hover:border-zinc-700"}`}
    >
      <input {...getInputProps({ "aria-label": "Files to upload" })} />

      {!isCompact && (
        <div className="flex items-center justify-center w-16 h-16 rounded-2xl bg-zinc-900 border border-zinc-800 mb-6">
          <UploadCloud className="w-7 h-7 text-zinc-400" />
        </div>
      )}

      <h3
        className={isCompact ? "text-sm font-medium" : "text-xl font-semibold"}
      >
        {isCompact ? "Drop more documents here" : "Drop documents here"}
      </h3>

      {!isCompact && (
        <p className="mt-3 text-sm text-zinc-400 max-w-md">
          Upload files to your organization&apos;s knowledge base.
        </p>
      )}

      {problems.length > 0 && (
        <div
          role="alert"
          className="mt-4 max-w-full space-y-1 text-sm text-red-400 text-left"
        >
          {problems.map((problem, i) => (
            <p key={i} className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <span className="min-w-0 break-words">{problem}</span>
            </p>
          ))}
        </div>
      )}

      <button
        type="button"
        onClick={(e) => {
          // The whole drop area also opens the file picker
          e.stopPropagation();
          open();
        }}
        className={`rounded-xl border border-zinc-700 px-4 py-2 text-sm hover:bg-zinc-900 ${isCompact ? "mt-3" : "mt-6"}`}
      >
        Browse files
      </button>

      {!isCompact && (
        <>
          <div className="mt-6 space-y-3 w-full max-w-sm">
            {DETAILS.map(([label, value]) => (
              <div
                key={label}
                className="flex items-center justify-between text-xs text-zinc-400 px-3 py-2 rounded-lg bg-zinc-900/50 border border-zinc-800/50"
              >
                <span>{label}</span>
                <span className="font-mono font-medium text-zinc-400">
                  {value}
                </span>
              </div>
            ))}
          </div>
          <div className="mt-4 text-left w-full max-w-sm">
            <p className="text-[10px] text-zinc-400 uppercase tracking-wider font-semibold mb-2 px-1">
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
                  className="text-[10px] text-zinc-400 px-2 py-1 rounded-md bg-zinc-900/50 border border-zinc-800/50"
                >
                  {step}
                </span>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
