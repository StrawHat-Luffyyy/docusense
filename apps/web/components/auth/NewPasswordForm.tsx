"use client";

import React, { useEffect, useRef, useState } from "react";
import { Lock } from "lucide-react";
import { authErrorMessage } from "./clerkErrors";
import { ErrorAlert, Field, StepHeading, SubmitButton } from "./fields";

export function NewPasswordForm({
  onSubmit,
}: {
  onSubmit: (password: string) => Promise<void>;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => inputRef.current?.focus(), []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password !== confirmation) {
      setError("The two passwords do not match.");
      inputRef.current?.focus();
      return;
    }
    setLoading(true);
    setError("");
    try {
      await onSubmit(password);
    } catch (err) {
      setError(authErrorMessage(err, "We could not save that password. Try again."));
      inputRef.current?.focus();
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="w-full">
      <StepHeading
        title="Choose a new password"
        description="This signs you out on your other devices."
      />
      <ErrorAlert message={error} />
      <form onSubmit={handleSubmit} className="space-y-5">
        <Field
          ref={inputRef}
          label="New password"
          icon={Lock}
          type="password"
          name="new-password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          readOnly={loading}
        />
        <Field
          label="Repeat new password"
          icon={Lock}
          type="password"
          name="confirm-password"
          autoComplete="new-password"
          value={confirmation}
          onChange={(e) => setConfirmation(e.target.value)}
          readOnly={loading}
        />
        <SubmitButton loading={loading}>Save password</SubmitButton>
      </form>
    </div>
  );
}
