"use client";

import { useEffect, useState } from "react";
import { Logo } from "@/components/ui/Logo";

const SLOW_AFTER_MS = 5000;

/** The shape of the workspace while it loads, and the reason when that is slow. */
export function WorkspaceSkeleton({ isSyncing }: { isSyncing: boolean }) {
  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <div className="flex h-14 shrink-0 items-center border-b px-4">
        <Logo />
      </div>
      <div className="flex min-h-0 flex-1">
        <div aria-hidden className="hidden w-76 shrink-0 border-r md:block">
          <div className="h-12 border-b" />
          {[72, 54, 63].map((width) => (
            <div key={width} className="animate-pulse border-b px-4 py-3">
              <div
                className="h-4 rounded bg-muted"
                style={{ width: `${width}%` }}
              />
              <div className="mt-2.5 h-3 w-2/5 rounded bg-muted" />
            </div>
          ))}
        </div>
        <div className="mx-auto flex max-w-2xl flex-1 flex-col justify-center px-4 sm:px-6">
          <div
            aria-hidden
            className="h-9 w-3/5 animate-pulse rounded bg-muted"
          />
          <div
            aria-hidden
            className="mt-8 h-16 animate-pulse rounded border bg-muted/50"
          />
          <div className="mt-4 min-h-12 text-sm text-muted-foreground">
            {isSyncing && <SyncMessage />}
          </div>
        </div>
      </div>
    </div>
  );
}

function SyncMessage() {
  const [isSlow, setIsSlow] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setIsSlow(true), SLOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);

  return (
    <div role="status">
      <p>Syncing your workspace...</p>
      {isSlow && (
        <p className="mt-1">
          Still working on it. If the server was asleep, waking it up can take a
          few minutes.
        </p>
      )}
    </div>
  );
}
