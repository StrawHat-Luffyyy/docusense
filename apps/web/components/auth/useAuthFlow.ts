"use client";

import { useEffect } from "react";
import { useAuth } from "@clerk/nextjs";
import { useRouter } from "next/navigation";

export const AFTER_AUTH_URL = "/dashboard";

/** Marks a page load that carries on an attempt started by an OAuth redirect. */
export const CONTINUE_PARAM = "continue";

export function isContinuing(): boolean {
  return new URLSearchParams(window.location.search).has(CONTINUE_PARAM);
}

export function useRedirectIfSignedIn() {
  const { isSignedIn } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (isSignedIn) router.replace(AFTER_AUTH_URL);
  }, [isSignedIn, router]);
}
