"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider, useTheme } from "next-themes";
import { useLayoutEffect, useState } from "react";
import { Toaster } from "sonner";
import { ClerkProvider, useAuth } from "@clerk/nextjs";
import { setClerkTokenGetter } from "@/lib/api/client";

function ClerkTokenInitializer({ children }: { children: React.ReactNode }) {
  const { getToken } = useAuth();

  // A layout effect, so it is in place before any query starts in an effect
  useLayoutEffect(() => {
    setClerkTokenGetter(getToken);
  }, [getToken]);

  return <>{children}</>;
}

// Clerk follows the page's own colours, so it needs no separate dark theme
const clerkAppearance = {
  variables: {
    colorPrimary: "var(--foreground)",
    colorPrimaryForeground: "var(--background)",
    colorBackground: "var(--popover)",
    colorForeground: "var(--popover-foreground)",
    colorMuted: "var(--muted)",
    colorMutedForeground: "var(--muted-foreground)",
    colorNeutral: "var(--foreground)",
    colorBorder: "var(--border)",
    colorInput: "var(--card)",
    colorInputForeground: "var(--foreground)",
    colorDanger: "var(--destructive)",
    colorSuccess: "var(--success)",
    colorWarning: "var(--warning)",
    colorRing: "var(--foreground)",
    fontFamily: "var(--font-sans)",
    borderRadius: "4px",
  },
};

function ThemedToaster() {
  const { resolvedTheme } = useTheme();
  return (
    <Toaster
      position="bottom-right"
      theme={resolvedTheme === "dark" ? "dark" : "light"}
    />
  );
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 60 * 1000,
            retry: 1,
          },
        },
      }),
  );

  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
      <QueryClientProvider client={queryClient}>
        <ClerkProvider
          signInUrl="/sign-in"
          signUpUrl="/sign-up"
          appearance={clerkAppearance}
        >
          <ClerkTokenInitializer>
            {children}
            <ThemedToaster />
          </ClerkTokenInitializer>
        </ClerkProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}
