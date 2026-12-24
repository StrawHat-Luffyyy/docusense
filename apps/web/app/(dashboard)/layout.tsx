"use client";

import { useAuth, UserButton } from "@clerk/nextjs";
import { TenantSwitcher } from "@/components/layout/TenantSwitcher";
import { WorkspaceSkeleton } from "@/components/layout/WorkspaceSkeleton";
import { Button } from "@/components/ui/Button";
import { Logo } from "@/components/ui/Logo";
import { useAuthSync } from "@/hooks/useAuthSync";
import { getErrorMessage } from "@/lib/api/errors";

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { isLoaded, isSignedIn, orgId } = useAuth();
  const { isSyncing, syncError, retrySync } = useAuthSync();

  if (isLoaded && !isSignedIn) return null;

  if (!isLoaded || isSyncing) {
    return <WorkspaceSkeleton isSyncing={isSyncing} />;
  }

  if (syncError) {
    return (
      <Centered>
        <div role="alert">
          <h1 className="text-2xl font-semibold tracking-tight">
            Couldn&apos;t open your workspace
          </h1>
          <p className="mt-2 text-muted-foreground">
            {getErrorMessage(syncError)}
          </p>
        </div>
        <Button variant="primary" onClick={() => void retrySync()}>
          Try again
        </Button>
        <UserButton showName />
      </Centered>
    );
  }

  if (!orgId) {
    return (
      <Centered>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Welcome to DocuSense
          </h1>
          <p className="mt-2 text-muted-foreground">
            Your documents live in a workspace. Choose one, or create your
            first.
          </p>
        </div>
        <div className="w-full rounded border border-input bg-card">
          <TenantSwitcher />
        </div>
        <UserButton showName />
      </Centered>
    );
  }

  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b px-3 sm:px-4">
        <Logo className="max-sm:[&>span]:sr-only" />
        <div className="flex min-w-0 items-center gap-2 sm:gap-4">
          <div className="w-44 sm:w-60">
            <TenantSwitcher />
          </div>
          <UserButton
            showName
            appearance={{
              elements: {
                userButtonBox: "flex flex-row-reverse items-center",
                userButtonOuterIdentifier:
                  "hidden sm:block text-sm font-medium text-foreground",
              },
            }}
          />
        </div>
      </header>
      <main className="flex min-h-0 flex-1">{children}</main>
    </div>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto flex min-h-dvh max-w-sm flex-col items-start justify-center gap-6 px-6">
      <Logo />
      {children}
    </div>
  );
}
