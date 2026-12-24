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
import { Button, textButtonClass } from "@/components/ui/Button";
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
    <section aria-label="Uploads" className="mt-5">
      <div className="flex items-center justify-between gap-3 pb-2 text-sm text-muted-foreground">
        <p role="status">
          {count("ready")} of {uploads.length} ready
          {failed > 0 && `, ${failed} failed`}
        </p>
        {hasFinished && (
          <button
            type="button"
            onClick={clearFinished}
            className={`shrink-0 ${textButtonClass}`}
          >
            Clear finished
          </button>
        )}
      </div>

      <ul className="divide-y border-y">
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
        <p className="pt-3 text-xs text-muted-foreground">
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
    <li className="py-2.5">
      <div className="flex items-center gap-3">
        {icon}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium" title={filename}>
            {filename}
          </p>
          <p
            className={`text-xs break-words ${phase === "failed" ? "text-destructive" : "text-muted-foreground"}`}
          >
            {text}
          </p>
        </div>
        {/* One button for both, so keyboard focus stays when it changes */}
        {(canRetry || isTransferring(upload)) && (
          <Button
            variant="ghost"
            size="icon"
            onClick={canRetry ? onRetry : onCancel}
            aria-label={`${canRetry ? "Retry" : "Cancel"} ${filename}`}
            title={canRetry ? "Retry" : "Cancel"}
          >
            {canRetry ? (
              <RotateCw aria-hidden className="size-4" />
            ) : (
              <X aria-hidden className="size-4" />
            )}
          </Button>
        )}
      </div>
      {phase === "uploading" && (
        <div
          role="progressbar"
          aria-label={`Upload progress of ${filename}`}
          aria-valuenow={upload.progress}
          aria-valuemin={0}
          aria-valuemax={100}
          className="mt-2 h-1 overflow-hidden bg-muted"
        >
          <div
            className="h-full origin-left bg-foreground transition-transform"
            style={{ transform: `scaleX(${upload.progress / 100})` }}
          />
        </div>
      )}
    </li>
  );
}

function describe(upload: UploadView): { icon: React.ReactNode; text: string } {
  const size = "size-4 shrink-0";
  const busy = <Loader2 className={`${size} animate-spin`} />;
  switch (upload.phase) {
    case "queued":
      return {
        icon: <Clock className={`${size} text-muted-foreground`} />,
        text: "Waiting for its turn",
      };
    case "uploading":
      return { icon: busy, text: `Uploading, ${upload.progress}%` };
    case "waiting":
      return {
        icon: <Clock className={`${size} text-muted-foreground`} />,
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
        icon: <CheckCircle className={`${size} text-success`} />,
        text: "Ready for questions",
      };
    case "failed":
      return {
        icon: <XCircle className={`${size} text-destructive`} />,
        text: upload.error,
      };
    case "cancelled":
      return {
        icon: <Ban className={`${size} text-muted-foreground`} />,
        text: "Cancelled",
      };
  }
}
