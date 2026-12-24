"use client";

import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import { KeyRound } from "lucide-react";
import { authErrorMessage } from "./clerkErrors";
import { ErrorAlert, Field, StepHeading, SubmitButton, linkClass } from "./fields";

const RESEND_SECONDS = 30;

interface CodeFormProps {
  title: string;
  description: React.ReactNode;
  label?: string;
  /** Backup codes contain letters, so they get a plain text keyboard */
  numeric?: boolean;
  onSubmit: (code: string) => Promise<void>;
  /** Sends the code. Leave out for codes that are not sent, like an authenticator app. */
  send?: () => Promise<void>;
  /** Send a code as soon as the form opens. Otherwise one is taken as already sent. */
  sendOnOpen?: boolean;
  describeError?: (err: unknown) => string;
  /** Links below the form: go back, use another method */
  children?: React.ReactNode;
}

const defaultDescribeError = (err: unknown) =>
  authErrorMessage(err, "Something went wrong. Try again.");

export function CodeForm({
  title,
  description,
  label = "Verification code",
  numeric = true,
  onSubmit,
  send,
  sendOnOpen = false,
  describeError = defaultDescribeError,
  children,
}: CodeFormProps) {
  const descriptionId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const opened = useRef(false);
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [cooldown, setCooldown] = useState(
    send && !sendOnOpen ? RESEND_SECONDS : 0,
  );

  const sendCode = useCallback(async () => {
    if (!send) return;
    setError("");
    setNotice("");
    setSending(true);
    try {
      await send();
      setNotice("Code sent.");
      setCooldown(RESEND_SECONDS);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setSending(false);
    }
  }, [send, describeError]);

  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    inputRef.current?.focus();
    if (sendOnOpen) void sendCode();
  }, [sendOnOpen, sendCode]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const value = code.replace(/\s/g, "");
    if (!value) {
      setError("Enter the code first.");
      inputRef.current?.focus();
      return;
    }
    setLoading(true);
    setError("");
    setNotice("");
    try {
      await onSubmit(value);
    } catch (err) {
      setError(describeError(err));
      inputRef.current?.focus();
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="w-full">
      <StepHeading
        title={title}
        description={description}
        descriptionId={descriptionId}
      />
      <ErrorAlert message={error} />

      <form onSubmit={handleSubmit} className="space-y-5">
        <Field
          ref={inputRef}
          label={label}
          icon={KeyRound}
          name="code"
          type="text"
          inputMode={numeric ? "numeric" : "text"}
          autoComplete={numeric ? "one-time-code" : "off"}
          autoCapitalize="none"
          spellCheck={false}
          aria-describedby={descriptionId}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          readOnly={loading}
          placeholder={numeric ? "Enter the 6-digit code" : "Enter a backup code"}
        />
        <SubmitButton loading={loading}>Verify</SubmitButton>
      </form>

      <div className="mt-6 flex flex-col items-center gap-3 text-sm font-medium text-zinc-600 dark:text-zinc-400">
        <p role="status">
          {sending ? "Sending code..." : notice}
        </p>
        {send && (
          <button
            type="button"
            onClick={sendCode}
            disabled={sending || loading || cooldown > 0}
            className={linkClass}
          >
            {cooldown > 0 ? `Resend code in ${cooldown}s` : "Resend code"}
          </button>
        )}
        {children}
      </div>
    </div>
  );
}
