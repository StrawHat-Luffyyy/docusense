import React from "react";
import {
  Ban,
  CheckCircle,
  Clock,
  Loader2,
  RotateCw,
  X,
  XCircle,
} from "lucide-react";
import {
  isTransferring,
  type UploadView,
  type useDocumentUpload,
} from "@/hooks/useDocumentUpload";

type Actions = Pick<
  ReturnType<typeof useDocumentUpload>,
  "cancel" | "retry" | "clearFinished"
>;

/** One row per file, with its own progress, result and action. */
export function UploadList({
  uploads,
  cancel,
  retry,
  clearFinished,
}: { uploads: UploadView[] } & Actions) {
  const count = (phase: UploadView["phase"]) =>
    uploads.filter((upload) => upload.phase === phase).length;
  const failed = count("failed");
  const isTransferRunning = uploads.some(isTransferring);
  const hasFinished = count("ready") + failed + count("cancelled") > 0;

  return (
    <section
      aria-label="Uploads"
      className="mt-3 rounded-3xl border border-zinc-800 bg-zinc-950 p-4 text-zinc-300"
    >
      <div className="flex items-center justify-between gap-3 px-1 pb-3 text-xs text-zinc-400">
        <p role="status">
          {count("ready")} of {uploads.length} ready
          {failed > 0 && `, ${failed} failed`}
        </p>
        {hasFinished && (
          <button
            type="button"
            onClick={clearFinished}
            className="shrink-0 font-medium text-indigo-400 hover:text-indigo-300"
          >
            Clear finished
          </button>
        )}
      </div>

      <ul className="space-y-2">
        {uploads.map((upload) => (
          <UploadRow
            key={upload.id}
            upload={upload}
            onCancel={() => cancel(upload.id)}
            onRetry={() => retry(upload.id)}
          />
        ))}
      </ul>

      {isTransferRunning && (
        <p className="px-1 pt-3 text-xs text-zinc-400">
          You can close this window, but keep the page open until the files are
          uploaded.
        </p>
      )}
    </section>
  );
}

function UploadRow({
  upload,
  onCancel,
  onRetry,
}: {
  upload: UploadView;
  onCancel: () => void;
  onRetry: () => void;
}) {
  const { filename, phase } = upload;
  const { icon, text } = describe(upload);
  const canRetry = phase === "failed" || phase === "cancelled";

  return (
    <li className="rounded-xl border border-zinc-800/50 bg-zinc-900/50 px-3 py-2.5">
      <div className="flex items-center gap-3">
        {icon}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm text-zinc-200" title={filename}>
            {filename}
          </p>
          <p
            className={`text-xs break-words ${phase === "failed" ? "text-red-400" : "text-zinc-400"}`}
          >
            {text}
          </p>
        </div>
        {/* One button for both, so keyboard focus stays when it changes */}
        {(canRetry || isTransferring(upload)) && (
          <button
            type="button"
            onClick={canRetry ? onRetry : onCancel}
            aria-label={`${canRetry ? "Retry" : "Cancel"} ${filename}`}
            title={canRetry ? "Retry" : "Cancel"}
            className="shrink-0 rounded-lg p-2 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 transition-colors"
          >
            {canRetry ? (
              <RotateCw className="w-4 h-4" />
            ) : (
              <X className="w-4 h-4" />
            )}
          </button>
        )}
      </div>
      {phase === "uploading" && (
        <div
          role="progressbar"
          aria-label={`Upload progress of ${filename}`}
          aria-valuenow={upload.progress}
          aria-valuemin={0}
          aria-valuemax={100}
          className="mt-2 h-1.5 rounded-full bg-zinc-800 overflow-hidden"
        >
          <div
            className="h-full bg-zinc-200 transition-all"
            style={{ width: `${upload.progress}%` }}
          />
        </div>
      )}
    </li>
  );
}

function describe(upload: UploadView): { icon: React.ReactNode; text: string } {
  const size = "w-4 h-4 shrink-0";
  const busy = <Loader2 className={`${size} text-zinc-300 animate-spin`} />;
  switch (upload.phase) {
    case "queued":
      return {
        icon: <Clock className={`${size} text-zinc-500`} />,
        text: "Waiting for its turn",
      };
    case "uploading":
      return { icon: busy, text: `Uploading, ${upload.progress}%` };
    case "waiting":
      return {
        icon: <Clock className={`${size} text-zinc-500`} />,
        text: `Too many requests. Goes on by itself after ${upload.seconds} seconds.`,
      };
    case "processing":
      return {
        icon: busy,
        text: upload.isStatusUnknown
          ? "Can't check the progress right now. Still trying."
          : "Reading and indexing",
      };
    case "ready":
      return {
        icon: <CheckCircle className={`${size} text-green-500`} />,
        text: "Ready for questions",
      };
    case "failed":
      return {
        icon: <XCircle className={`${size} text-red-500`} />,
        text: upload.error,
      };
    case "cancelled":
      return {
        icon: <Ban className={`${size} text-zinc-500`} />,
        text: "Cancelled",
      };
  }
}
