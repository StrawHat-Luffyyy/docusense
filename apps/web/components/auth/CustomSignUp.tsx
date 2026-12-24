"use client";

import React, { useEffect, useRef, useState } from "react";
import { useSignUp } from "@clerk/nextjs/legacy";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { AtSign, Lock, Mail, Phone, User, type LucideIcon } from "lucide-react";
import { CodeForm } from "./CodeForm";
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

type SignUpAttempt = NonNullable<ReturnType<typeof useSignUp>["signUp"]>;

/** Details Clerk can ask for that this form knows how to collect. */
const DETAILS = {
  first_name: { param: "firstName", label: "First name", icon: User, type: "text", autoComplete: "given-name" },
  last_name: { param: "lastName", label: "Last name", icon: User, type: "text", autoComplete: "family-name" },
  username: { param: "username", label: "Username", icon: AtSign, type: "text", autoComplete: "username" },
  email_address: { param: "emailAddress", label: "Work email", icon: Mail, type: "email", autoComplete: "email" },
  phone_number: { param: "phoneNumber", label: "Phone number", icon: Phone, type: "tel", autoComplete: "tel" },
  password: { param: "password", label: "Password", icon: Lock, type: "password", autoComplete: "new-password" },
} satisfies Record<
  string,
  { param: string; label: string; icon: LucideIcon; type: string; autoComplete: string }
>;

type Detail = keyof typeof DETAILS;

type Step =
  | { name: "start" }
  | { name: "verify"; attempt: SignUpAttempt; strategy: "email_code" | "phone_code"; sentTo: string }
  | { name: "details"; attempt: SignUpAttempt; missing: Detail[] }
  | { name: "blocked" };

/** What to show next for a sign-up that is not complete. */
function nextStep(attempt: SignUpAttempt): Step {
  if (attempt.unverifiedFields.includes("email_address")) {
    return { name: "verify", attempt, strategy: "email_code", sentTo: attempt.emailAddress ?? "your email" };
  }
  if (attempt.unverifiedFields.includes("phone_number")) {
    return { name: "verify", attempt, strategy: "phone_code", sentTo: attempt.phoneNumber ?? "your phone" };
  }
  const missing = attempt.missingFields;
  if (missing.length > 0 && missing.every((f): f is Detail => f in DETAILS)) {
    return { name: "details", attempt, missing };
  }
  return { name: "blocked" };
}

export function CustomSignUp() {
  const { isLoaded, signUp, setActive } = useSignUp();
  const router = useRouter();
  const checkedReturn = useRef(false);
  const [emailAddress, setEmailAddress] = useState("");
  const [password, setPassword] = useState("");
  const [details, setDetails] = useState<Partial<Record<Detail, string>>>({});
  const [step, setStep] = useState<Step>({ name: "start" });
  const [restarted, setRestarted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useRedirectIfSignedIn();

  // Google and GitHub sign-ups come back here when they fail or need more details
  useEffect(() => {
    if (!isLoaded || checkedReturn.current) return;
    checkedReturn.current = true;

    const oauthError = signUp.verifications?.externalAccount?.error;
    if (oauthError) {
      setError(apiErrorMessage(oauthError, "That sign-up did not work. Try again."));
      // Clerk keeps the failed attempt, and would show this again on every visit
      signUp.create({}).catch(() => {});
    } else if (isContinuing() && signUp.status === "missing_requirements") {
      setStep(nextStep(signUp));
    }
  }, [isLoaded, signUp]);

  const advance = async (attempt: SignUpAttempt) => {
    if (attempt.status === "complete") {
      await setActive?.({ session: attempt.createdSessionId });
      router.push(AFTER_AUTH_URL);
      return;
    }
    if (attempt.status === "abandoned") {
      setStep({ name: "start" });
      setError("This sign-up expired. Start again.");
      return;
    }
    setStep(nextStep(attempt));
  };

  const run = async (request: () => Promise<SignUpAttempt>) => {
    setLoading(true);
    setError("");
    try {
      await advance(await request());
    } catch (err) {
      if (hasErrorCode(err, "session_exists")) {
        router.replace(AFTER_AUTH_URL);
        return;
      }
      setError(authErrorMessage(err, "We could not create your account. Try again."));
    }
    setLoading(false);
  };

  const startOver = () => {
    setError("");
    setRestarted(true);
    setStep({ name: "start" });
  };

  if (step.name === "verify") {
    const { attempt, strategy, sentTo } = step;
    const isEmail = strategy === "email_code";
    return (
      <CodeForm
        key={strategy}
        title={isEmail ? "Verify email" : "Verify phone"}
        description={
          <>
            Enter the code we send to{" "}
            <span className="text-zinc-800 dark:text-zinc-200">{sentTo}</span>.
            It can take a minute to arrive.
          </>
        }
        send={async () => {
          await attempt.prepareVerification({ strategy });
        }}
        sendOnOpen
        onSubmit={async (code) =>
          advance(await attempt.attemptVerification({ strategy, code }))
        }
      >
        <button type="button" onClick={startOver} className={linkClass}>
          {isEmail ? "Change email" : "Start again"}
        </button>
      </CodeForm>
    );
  }

  if (step.name === "details") {
    const { attempt, missing } = step;
    return (
      <div className="w-full">
        <StepHeading
          title="Almost done"
          description="We need a few more details to create your account."
        />
        <ErrorAlert message={error} />
        <form
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            const params = Object.fromEntries(
              missing.map((f) => [DETAILS[f].param, details[f] ?? ""]),
            );
            void run(() => attempt.update(params));
          }}
        >
          {missing.map((f, i) => (
            <Field
              key={f}
              label={DETAILS[f].label}
              icon={DETAILS[f].icon}
              type={DETAILS[f].type}
              name={f}
              autoComplete={DETAILS[f].autoComplete}
              autoFocus={i === 0}
              value={details[f] ?? ""}
              onChange={(e) => {
                const { value } = e.target;
                setDetails((d) => ({ ...d, [f]: value }));
              }}
              readOnly={loading}
            />
          ))}
          <SubmitButton loading={loading}>Continue</SubmitButton>
        </form>
        <div className="mt-6 text-center text-sm">
          <button type="button" onClick={startOver} className={linkClass}>
            Start again
          </button>
        </div>
      </div>
    );
  }

  if (step.name === "blocked") {
    return (
      <div className="w-full">
        <div role="alert">
          <StepHeading
            title="We could not finish your sign-up"
            description="Your account needs something this page cannot collect. Ask your workspace admin for an invite, or try again with Google or GitHub."
          />
        </div>
        <button type="button" onClick={startOver} className={`text-sm ${linkClass}`}>
          Start again
        </button>
      </div>
    );
  }

  return (
    <div className="w-full">
      <StepHeading
        title="Create your account"
        description="Get started with DocuSense"
      />
      <ErrorAlert message={error} />

      <OAuthButtons attempt={signUp} disabled={loading} onError={setError} />

      <form
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (!isLoaded) return;
          void run(() =>
            signUp.create({ emailAddress: emailAddress.trim(), password }),
          );
        }}
      >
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
          autoComplete="new-password"
          placeholder="••••••••"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          readOnly={loading}
        />
        {/* Clerk's bot check renders in this element */}
        <div id="clerk-captcha" />
        <SubmitButton loading={loading} disabled={!isLoaded}>
          Continue
        </SubmitButton>
      </form>

      <div className="mt-8 text-center text-sm font-medium text-zinc-600 dark:text-zinc-400">
        Already have an account?{" "}
        <Link href="/sign-in" className={linkClass}>
          Sign in
        </Link>
      </div>
    </div>
  );
}
