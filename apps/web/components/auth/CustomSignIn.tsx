"use client";

import React, { useEffect, useRef, useState } from "react";
import { useSignIn } from "@clerk/nextjs/legacy";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Mail, Lock } from "lucide-react";
import { ContinueSignIn, type SignInAttempt } from "./ContinueSignIn";
import { OAuthButtons } from "./OAuthButtons";
import { apiErrorMessage, authErrorMessage, hasErrorCode } from "./clerkErrors";
import {
  ErrorAlert,
  Field,
  StepHeading,
  SubmitButton,
  linkClass,
} from "./fields";
import {
  AFTER_AUTH_URL,
  isContinuing,
  useRedirectIfSignedIn,
} from "./useAuthFlow";

export function CustomSignIn() {
  const { isLoaded, signIn, setActive } = useSignIn();
  const router = useRouter();
  const checkedReturn = useRef(false);
  const [emailAddress, setEmailAddress] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState<SignInAttempt | null>(null);
  const [restarted, setRestarted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useRedirectIfSignedIn();

  // Google and GitHub sign-ins come back here when they fail or need another step
  useEffect(() => {
    if (!isLoaded || checkedReturn.current) return;
    checkedReturn.current = true;

    const { error: oauthError, strategy } = signIn.firstFactorVerification;
    if (oauthError && strategy?.startsWith("oauth_")) {
      setError(apiErrorMessage(oauthError, "That sign-in did not work. Try again."));
      // Clerk keeps the failed attempt, and would show this again on every visit
      signIn.create({}).catch(() => {});
    } else if (
      isContinuing() &&
      signIn.status &&
      !["needs_identifier", "complete"].includes(signIn.status)
    ) {
      setPending(signIn);
    }
  }, [isLoaded, signIn]);

  const finish = async (sessionId: string | null) => {
    await setActive?.({ session: sessionId });
    router.push(AFTER_AUTH_URL);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isLoaded) return;

    setLoading(true);
    setError("");
    try {
      const result = await signIn.create({
        strategy: "password",
        identifier: emailAddress.trim(),
        password,
      });
      if (result.status === "complete") {
        await finish(result.createdSessionId);
        return;
      }
      setPending(result);
    } catch (err) {
      if (hasErrorCode(err, "session_exists")) {
        router.replace(AFTER_AUTH_URL);
        return;
      }
      // One message for all of these, so the form does not reveal who has an account
      const wrongCredentials = hasErrorCode(
        err,
        "form_identifier_not_found",
        "form_password_incorrect",
        "strategy_for_user_invalid",
      );
      setError(
        wrongCredentials
          ? "That email and password do not match. If you usually sign in with Google or GitHub, use that button."
          : authErrorMessage(err, "We could not sign you in. Try again."),
      );
    }
    setLoading(false);
  };

  if (pending) {
    return (
      <ContinueSignIn
        attempt={pending}
        onComplete={finish}
        onRestart={() => {
          setPending(null);
          setPassword("");
          setRestarted(true);
        }}
      />
    );
  }

  return (
    <div className="w-full">
      <StepHeading
        title="Welcome back"
        description="Sign in to your DocuSense account"
      />
      <ErrorAlert message={error} />

      <OAuthButtons attempt={signIn} disabled={loading} onError={setError} />

      <form onSubmit={handleSubmit} className="space-y-5">
        <Field
          label="Work email"
          icon={Mail}
          type="email"
          name="email"
          autoComplete="email"
          placeholder="you@company.com"
          autoFocus={restarted}
          value={emailAddress}
          onChange={(e) => setEmailAddress(e.target.value)}
          readOnly={loading}
        />
        <Field
          label="Password"
          icon={Lock}
          type="password"
          name="password"
          autoComplete="current-password"
          placeholder="••••••••"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          readOnly={loading}
          aside={
            <Link href="/forgot-password" className={`text-xs ${linkClass}`}>
              Forgot password?
            </Link>
          }
        />
        <SubmitButton loading={loading} disabled={!isLoaded}>
          Sign in
        </SubmitButton>
      </form>

      <div className="mt-8 text-center text-sm font-medium text-zinc-600 dark:text-zinc-400">
        Don&apos;t have an account?{" "}
        <Link href="/sign-up" className={linkClass}>
          Create one
        </Link>
      </div>
    </div>
  );
}
