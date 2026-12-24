"use client";

import React, { useState } from "react";
import { ErrorCode, useDropzone, type FileRejection } from "react-dropzone";
import { AlertCircle } from "lucide-react";
import {
  ACCEPTED_FILES,
  MAX_FILE_BYTES,
} from "@/components/documents/fileTypes";
import { Button } from "@/components/ui/Button";
import { formatBytes } from "@/lib/format";

const MAX_FILES = 10;
const MAX_MESSAGES = 5;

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
      className={`flex w-full cursor-pointer flex-col items-center justify-center rounded border border-dashed px-4 text-center transition-colors sm:px-8 ${
        isCompact ? "py-6" : "py-14"
      } ${isDragActive ? "border-foreground bg-muted" : "border-input hover:border-foreground"}`}
    >
      <input {...getInputProps({ "aria-label": "Files to upload" })} />

      <h3 className={isCompact ? "text-sm font-medium" : "text-lg font-medium"}>
        {isCompact ? "Drop more files here" : "Drop files here"}
      </h3>
      {!isCompact && (
        <p className="mt-1.5 text-sm text-muted-foreground">
          PDF, Word (.docx) or text. Up to {formatBytes(MAX_FILE_BYTES)} each,{" "}
          {MAX_FILES} at once.
        </p>
      )}

      {problems.length > 0 && (
        <div
          role="alert"
          className="mt-4 max-w-full space-y-1 text-left text-sm text-destructive"
        >
          {problems.map((problem, i) => (
            <p key={i} className="flex items-start gap-2">
              <AlertCircle aria-hidden className="mt-0.5 size-4 shrink-0" />
              <span className="min-w-0 break-words">{problem}</span>
            </p>
          ))}
        </div>
      )}

      <Button
        variant={isCompact ? "secondary" : "primary"}
        size={isCompact ? "sm" : "md"}
        onClick={(e) => {
          // The whole drop area also opens the file picker
          e.stopPropagation();
          open();
        }}
        className={isCompact ? "mt-3" : "mt-6"}
      >
        Browse files
      </Button>
    </div>
  );
}
