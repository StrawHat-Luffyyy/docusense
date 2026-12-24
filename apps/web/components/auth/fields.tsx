"use client";

import React, { useId } from "react";
import { Loader2 } from "lucide-react";
import { twMerge } from "tailwind-merge";
import { buttonVariants, textButtonClass } from "@/components/ui/Button";

export const linkClass = textButtonClass;

/** The line of links below a form. */
export const footnoteClass = "mt-8 text-sm text-muted-foreground";

export function StepHeading({
  title,
  description,
  descriptionId,
}: {
  title: string;
  description: React.ReactNode;
  descriptionId?: string;
}) {
  return (
    <div className="mb-8">
      <h1 className="text-3xl font-semibold tracking-tight text-balance">
        {title}
      </h1>
      <p id={descriptionId} className="mt-2 text-muted-foreground">
        {description}
      </p>
    </div>
  );
}

/** Always in the page, so screen readers announce the text when it appears. */
export function ErrorAlert({ message }: { message: string }) {
  return (
    <div role="alert">
      {message && (
        <p className="mb-6 border-l-2 border-destructive pl-3 text-sm text-destructive">
          {message}
        </p>
      )}
    </div>
  );
}

interface FieldProps extends React.ComponentProps<"input"> {
  label: string;
  /** Shown on the right of the label */
  aside?: React.ReactNode;
}

export function Field({ label, aside, ...input }: FieldProps) {
  const id = useId();
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between">
        <label htmlFor={id} className="text-sm font-medium">
          {label}
        </label>
        {aside}
      </div>
      <input
        id={id}
        required
        className="h-11 w-full rounded border border-input bg-card px-3 outline-offset-0 placeholder:text-muted-foreground read-only:opacity-70"
        {...input}
      />
    </div>
  );
}

export function SubmitButton({
  loading,
  disabled,
  children,
}: {
  loading: boolean;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="submit"
      disabled={disabled}
      // Not "disabled" while loading: that would drop keyboard focus
      aria-disabled={loading}
      onClick={(e) => {
        if (loading) e.preventDefault();
      }}
      className={twMerge(
        buttonVariants({ variant: "primary", size: "lg" }),
        "w-full aria-disabled:opacity-50",
      )}
    >
      {loading ? (
        <>
          <Loader2 aria-hidden="true" className="h-5 w-5 animate-spin" />
          <span className="sr-only">Please wait</span>
        </>
      ) : (
        children
      )}
    </button>
  );
}
