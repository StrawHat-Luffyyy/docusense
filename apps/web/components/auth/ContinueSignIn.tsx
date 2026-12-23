"use client";

import React, { useState } from "react";
import type { useSignIn } from "@clerk/nextjs/legacy";
import { CodeForm } from "./CodeForm";
import { NewPasswordForm } from "./NewPasswordForm";
import { StepHeading, linkClass } from "./fields";

export type SignInAttempt = NonNullable<ReturnType<typeof useSignIn>["signIn"]>;

/** A way to prove it is you that these forms can handle. */
type Method =
  | { strategy: "totp" }
  | { strategy: "phone_code"; phoneNumberId: string; safeIdentifier: string }
  | { strategy: "email_code"; emailAddressId: string; safeIdentifier: string }
  | { strategy: "backup_code" };

// Best first. Backup codes run out, so they come last.
const PREFERENCE = ["totp", "phone_code", "email_code", "backup_code"];

function usableMethods(attempt: SignInAttempt): Method[] {
  const isFirst = attempt.status === "needs_first_factor";
  const offered =
    (isFirst ? attempt.supportedFirstFactors : attempt.supportedSecondFactors) ??
    [];
  return offered
    .filter((f): f is Extract<typeof f, Method> =>
      PREFERENCE.includes(f.strategy),
    )
    .sort(
      (a, b) =>
        PREFERENCE.indexOf(a.strategy) - PREFERENCE.indexOf(b.strategy),
    );
}

function methodKey(method: Method): string {
  if (method.strategy === "phone_code") return method.phoneNumberId;
  if (method.strategy === "email_code") return method.emailAddressId;
  return method.strategy;
}

function methodLabel(method: Method): string {
  switch (method.strategy) {
    case "totp":
      return "Use your authenticator app";
    case "phone_code":
      return `Text a code to ${method.safeIdentifier}`;
    case "email_code":
      return `Email a code to ${method.safeIdentifier}`;
    case "backup_code":
      return "Use a backup code";
  }
}

function methodDescription(method: Method): string {
  switch (method.strategy) {
    case "totp":
      return "Enter the code from your authenticator app.";
    case "phone_code":
      return `Enter the code we text to ${method.safeIdentifier}.`;
    case "email_code":
      return `Enter the code we email to ${method.safeIdentifier}. It can take a minute to arrive.`;
    case "backup_code":
      return "Enter one of the backup codes you saved. Each code works once.";
  }
}

function sendCode(attempt: SignInAttempt, method: Method) {
  const isFirst = attempt.status === "needs_first_factor";
  if (method.strategy === "phone_code") {
    const params = {
      strategy: method.strategy,
      phoneNumberId: method.phoneNumberId,
    };
    return isFirst
      ? attempt.prepareFirstFactor(params)
      : attempt.prepareSecondFactor(params);
  }
  if (method.strategy === "email_code") {
    const params = {
      strategy: method.strategy,
      emailAddressId: method.emailAddressId,
    };
    return isFirst
      ? attempt.prepareFirstFactor(params)
      : attempt.prepareSecondFactor(params);
  }
}

function checkCode(attempt: SignInAttempt, method: Method, code: string) {
  if (
    attempt.status === "needs_first_factor" &&
    (method.strategy === "phone_code" || method.strategy === "email_code")
  ) {
    return attempt.attemptFirstFactor({ strategy: method.strategy, code });
  }
  return attempt.attemptSecondFactor({ strategy: method.strategy, code });
}

interface ContinueSignInProps {
  /** A sign-in that is not complete yet */
  attempt: SignInAttempt;
  onComplete: (sessionId: string | null) => Promise<void>;
  onRestart: () => void;
}

/** Whatever Clerk still needs before it opens a session, one step at a time. */
export function ContinueSignIn({
  attempt: initialAttempt,
  onComplete,
  onRestart,
}: ContinueSignInProps) {
  // Clerk updates the attempt in place, so the status is copied to trigger a render
  const [{ attempt, status }, setCurrent] = useState({
    attempt: initialAttempt,
    status: initialAttempt.status,
  });
  const [chosenKey, setChosenKey] = useState<string | null>(null);
  const [lastSentKey, setLastSentKey] = useState<string | null>(null);

  const advance = async (next: SignInAttempt) => {
    if (next.status === "complete") {
      await onComplete(next.createdSessionId);
      return;
    }
    setChosenKey(null);
    setLastSentKey(null);
    setCurrent({ attempt: next, status: next.status });
  };

  const restart = (
    <button type="button" onClick={onRestart} className={linkClass}>
      Start again
    </button>
  );

  if (status === "needs_new_password") {
    return (
      <NewPasswordForm
        onSubmit={async (password) =>
          advance(
            await attempt.resetPassword({
              password,
              signOutOfOtherSessions: true,
            }),
          )
        }
      />
    );
  }

  const needsCode =
    status === "needs_first_factor" ||
    status === "needs_second_factor" ||
    status === "needs_client_trust";
  const methods = needsCode ? usableMethods(attempt) : [];
  const method = methods.find((m) => methodKey(m) === chosenKey) ?? methods[0];

  if (!method) {
    return (
      <div className="w-full">
        <StepHeading
          title="We need another way to check it is you"
          description={
            needsCode
              ? "Your account uses a sign-in method this page does not support. Try Google or GitHub if you have used them before, or ask your workspace admin for help."
              : "This sign-in needs an extra security check that did not finish. Start again, and ask your workspace admin for help if it keeps happening."
          }
        />
        <div className="text-sm" role="alert">
          {restart}
        </div>
      </div>
    );
  }

  const key = methodKey(method);
  const isSent =
    method.strategy === "phone_code" || method.strategy === "email_code";

  return (
    <CodeForm
      key={`${status}-${key}`}
      title={
        status === "needs_client_trust"
          ? "Confirm this device"
          : status === "needs_second_factor"
            ? "Two-step verification"
            : "Check it is you"
      }
      description={
        status === "needs_client_trust"
          ? `You have not signed in on this device before. ${methodDescription(method)}`
          : methodDescription(method)
      }
      label={method.strategy === "backup_code" ? "Backup code" : undefined}
      numeric={method.strategy !== "backup_code"}
      send={
        isSent
          ? async () => {
              await sendCode(attempt, method);
              setLastSentKey(key);
            }
          : undefined
      }
      sendOnOpen={isSent && lastSentKey !== key}
      onSubmit={async (code) => advance(await checkCode(attempt, method, code))}
    >
      {methods
        .filter((m) => m !== method)
        .map((m) => (
          <button
            key={methodKey(m)}
            type="button"
            onClick={() => setChosenKey(methodKey(m))}
            className={linkClass}
          >
            {methodLabel(m)}
          </button>
        ))}
      {restart}
    </CodeForm>
  );
}
