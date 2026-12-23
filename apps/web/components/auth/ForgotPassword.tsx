"use client";

import React, { useState } from "react";
import { useSignIn } from "@clerk/nextjs/legacy";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Mail } from "lucide-react";
import { CodeForm } from "./CodeForm";
import { ContinueSignIn, type SignInAttempt } from "./ContinueSignIn";
import { accountNeutralMessage, hasErrorCode } from "./clerkErrors";
import {
  ErrorAlert,
  Field,
  StepHeading,
  SubmitButton,
  linkClass,
} from "./fields";
import { AFTER_AUTH_URL, useRedirectIfSignedIn } from "./useAuthFlow";

const STRATEGY = "reset_password_email_code";

// Same words for a wrong code, an expired code and an email without an account
const describeCodeError = (err: unknown) =>
  accountNeutralMessage(err) ??
  "That code is not right or has expired. Check it, or request a new one.";

export function ForgotPassword() {
  const { isLoaded, signIn, setActive } = useSignIn();
  const router = useRouter();
  const [step, setStep] = useState<"email" | "code" | "continue">("email");
  const [emailAddress, setEmailAddress] = useState("");
  // Stays null when Clerk has no password account for this email. The page never says so.
  const [attempt, setAttempt] = useState<SignInAttempt | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useRedirectIfSignedIn();

  const requestCode = async () => {
    if (!isLoaded) return;
    setAttempt(null);
    try {
      setAttempt(
        await signIn.create({
          strategy: STRATEGY,
          identifier: emailAddress.trim(),
        }),
      );
    } catch (err) {
      if (hasErrorCode(err, "session_exists")) {
        router.replace(AFTER_AUTH_URL);
        return;
      }
      // Anything else could tell a stranger whether this email has an account
      if (accountNeutralMessage(err)) throw err;
    }
  };

  const handleEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      await requestCode();
      setStep("code");
    } catch (err) {
      setError(describeCodeError(err));
    }
    setLoading(false);
  };

  const handleCode = async (code: string) => {
    if (!attempt) throw new Error("No reset in progress");
    const result = await attempt.attemptFirstFactor({
      strategy: STRATEGY,
      code,
    });
    setAttempt(result);
    setStep("continue");
  };

  const restart = () => {
    setAttempt(null);
    setStep("email");
  };

  if (step === "continue" && attempt) {
    return (
      <ContinueSignIn
        attempt={attempt}
        onComplete={async (sessionId) => {
          await setActive?.({ session: sessionId });
          router.push(AFTER_AUTH_URL);
        }}
        onRestart={restart}
      />
    );
  }

  if (step === "code") {
    return (
      <CodeForm
        title="Check your email"
        description={
          <>
            If{" "}
            <span className="text-zinc-800 dark:text-zinc-200">
              {emailAddress.trim()}
            </span>{" "}
            has a DocuSense password, we sent a reset code to it.
          </>
        }
        send={requestCode}
        onSubmit={handleCode}
        describeError={describeCodeError}
      >
        <button type="button" onClick={restart} className={linkClass}>
          Use a different email
        </button>
        <Link href="/sign-in" className={linkClass}>
          Back to sign in
        </Link>
      </CodeForm>
    );
  }

  return (
    <div className="w-full">
      <StepHeading
        title="Reset your password"
        description="Enter your email and we will send you a code."
      />
      <ErrorAlert message={error} />
      <form onSubmit={handleEmail} className="space-y-5">
        <Field
          label="Work email"
          icon={Mail}
          type="email"
          name="email"
          autoComplete="email"
          placeholder="you@company.com"
          autoFocus
          value={emailAddress}
          onChange={(e) => setEmailAddress(e.target.value)}
          readOnly={loading}
        />
        <SubmitButton loading={loading} disabled={!isLoaded}>
          Send code
        </SubmitButton>
      </form>
      <div className="mt-8 text-center text-sm font-medium text-zinc-600 dark:text-zinc-400">
        <Link href="/sign-in" className={linkClass}>
          Back to sign in
        </Link>
      </div>
    </div>
  );
}
