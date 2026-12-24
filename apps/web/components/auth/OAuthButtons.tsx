"use client";

import React, { useEffect, useState } from "react";
import { authErrorMessage } from "./clerkErrors";
import { AFTER_AUTH_URL } from "./useAuthFlow";

type Strategy = "oauth_google" | "oauth_github";

interface OAuthButtonsProps {
  /** The Clerk sign-in or sign-up attempt. Undefined until Clerk has loaded. */
  attempt:
    | {
        authenticateWithRedirect: (params: {
          strategy: Strategy;
          redirectUrl: string;
          redirectUrlComplete: string;
        }) => Promise<void>;
      }
    | undefined;
  disabled: boolean;
  onError: (message: string) => void;
}

const buttonClass =
  "w-full flex items-center justify-center gap-3 px-4 py-3.5 border border-zinc-200 dark:border-zinc-800 rounded-xl bg-white dark:bg-zinc-950 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-900 transition-colors disabled:opacity-50 font-semibold shadow-sm";

export function OAuthButtons({ attempt, disabled, onError }: OAuthButtonsProps) {
  const [redirecting, setRedirecting] = useState(false);

  // The Back button can restore this page exactly as it was left
  useEffect(() => {
    const reset = (e: PageTransitionEvent) => {
      if (e.persisted) setRedirecting(false);
    };
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  }, []);

  const start = async (strategy: Strategy) => {
    if (!attempt) return;
    onError("");
    setRedirecting(true);
    try {
      await attempt.authenticateWithRedirect({
        strategy,
        redirectUrl: "/sso-callback",
        redirectUrlComplete: AFTER_AUTH_URL,
      });
    } catch (err) {
      setRedirecting(false);
      onError(
        authErrorMessage(
          err,
          "We could not start that sign-in. Try again, or use your email.",
        ),
      );
    }
  };

  const inactive = !attempt || disabled || redirecting;

  return (
    <>
      <div className="space-y-4 mb-6">
        <button
          type="button"
          disabled={inactive}
          onClick={() => start("oauth_google")}
          className={buttonClass}
        >
          <svg aria-hidden="true" className="h-5 w-5" viewBox="0 0 24 24">
            <path
              d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
              fill="#4285F4"
            />
            <path
              d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
              fill="#34A853"
            />
            <path
              d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
              fill="#FBBC05"
            />
            <path
              d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
              fill="#EA4335"
            />
          </svg>
          Continue with Google
        </button>
        <button
          type="button"
          disabled={inactive}
          onClick={() => start("oauth_github")}
          className={buttonClass}
        >
          <svg
            aria-hidden="true"
            className="h-5 w-5 text-zinc-900 dark:text-white"
            viewBox="0 0 24 24"
            fill="currentColor"
          >
            <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.531 1.032 1.531 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z" />
          </svg>
          Continue with GitHub
        </button>
      </div>

      <div className="relative flex items-center py-2 mb-6">
        <div className="flex-grow border-t border-zinc-200 dark:border-zinc-800"></div>
        <span className="flex-shrink-0 mx-4 text-xs font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-widest">
          Or use your email
        </span>
        <div className="flex-grow border-t border-zinc-200 dark:border-zinc-800"></div>
      </div>
    </>
  );
}
