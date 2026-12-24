"use client";

import { useEffect, useRef, useState } from "react";
import { useClerk } from "@clerk/nextjs";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { linkClass } from "./fields";
import { AFTER_AUTH_URL, CONTINUE_PARAM } from "./useAuthFlow";

const TIMEOUT_MS = 20_000;

const CONTINUE_SIGN_IN = `/sign-in?${CONTINUE_PARAM}=1`;
const CONTINUE_SIGN_UP = `/sign-up?${CONTINUE_PARAM}=1`;

/**
 * Finishes a Google or GitHub redirect. Clerk's own callback component hides
 * failures, which left people watching a spinner forever.
 */
export function SSOCallback() {
  const clerk = useClerk();
  const started = useRef(false);
  const [stuck, setStuck] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setStuck(true), TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    clerk
      .handleRedirectCallback({
        signInUrl: "/sign-in",
        signUpUrl: "/sign-up",
        signInForceRedirectUrl: AFTER_AUTH_URL,
        signUpForceRedirectUrl: AFTER_AUTH_URL,
        firstFactorUrl: CONTINUE_SIGN_IN,
        secondFactorUrl: CONTINUE_SIGN_IN,
        resetPasswordUrl: CONTINUE_SIGN_IN,
        signInProtectCheckUrl: CONTINUE_SIGN_IN,
        continueSignUpUrl: CONTINUE_SIGN_UP,
        verifyEmailAddressUrl: CONTINUE_SIGN_UP,
        verifyPhoneNumberUrl: CONTINUE_SIGN_UP,
        signUpProtectCheckUrl: CONTINUE_SIGN_UP,
      })
      .catch(() => setStuck(true));
  }, [clerk]);

  return (
    <div className="flex min-h-screen items-center justify-center flex-col gap-4 px-4 text-center">
      <div role="alert">
        {stuck && (
          <div className="space-y-3">
            <h1 className="text-xl font-semibold">
              We could not finish signing you in
            </h1>
            <p className="text-muted-foreground">
              Nothing was changed. Go back and try again, or use your email.
            </p>
            <Link href="/sign-in" className={linkClass}>
              Back to sign in
            </Link>
          </div>
        )}
      </div>
      {!stuck && (
        <>
          <Loader2 aria-hidden="true" className="size-6 animate-spin" />
          <p role="status" className="text-muted-foreground">
            Signing you in...
          </p>
        </>
      )}
      {/* A new account made here goes through Clerk's bot check, which renders in this element */}
      <div id="clerk-captcha" />
    </div>
  );
}
