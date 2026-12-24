"use client";

import React, { useId } from "react";
import { ArrowRight, Loader2, type LucideIcon } from "lucide-react";

export const linkClass =
  "font-semibold text-indigo-600 dark:text-indigo-400 hover:underline transition-colors disabled:opacity-50 disabled:no-underline";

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
    <div className="space-y-3 mb-8 text-center sm:text-left">
      <h2 className="text-3xl font-extrabold text-zinc-900 dark:text-white tracking-tight">
        {title}
      </h2>
      <p
        id={descriptionId}
        className="text-sm font-medium text-zinc-500 dark:text-zinc-400"
      >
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
        <p className="mb-6 p-4 rounded-xl bg-red-50 text-red-600 dark:bg-red-500/10 dark:text-red-400 text-sm border border-red-200 dark:border-red-500/20 font-medium">
          {message}
        </p>
      )}
    </div>
  );
}

interface FieldProps extends React.ComponentProps<"input"> {
  label: string;
  icon: LucideIcon;
  /** Shown on the right of the label */
  aside?: React.ReactNode;
}

export function Field({ label, icon: Icon, aside, ...input }: FieldProps) {
  const id = useId();
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <label
          htmlFor={id}
          className="text-sm font-semibold text-zinc-700 dark:text-zinc-300"
        >
          {label}
        </label>
        {aside}
      </div>
      <div className="relative">
        <Icon
          aria-hidden="true"
          className="absolute left-3.5 top-1/2 -translate-y-1/2 h-5 w-5 text-zinc-400"
        />
        <input
          id={id}
          required
          className="w-full pl-11 pr-4 py-3 bg-white dark:bg-zinc-950/50 border border-zinc-200 dark:border-zinc-800 rounded-xl outline-none focus:ring-2 focus:ring-indigo-500/50 focus:border-indigo-500 text-zinc-900 dark:text-white transition-all placeholder:text-zinc-500 shadow-sm read-only:opacity-70"
          {...input}
        />
      </div>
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
      className="w-full flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-8 py-3.5 text-base font-semibold text-white transition-all hover:bg-indigo-500 shadow-lg shadow-indigo-500/30 hover:shadow-indigo-500/50 disabled:opacity-70 disabled:cursor-not-allowed aria-disabled:opacity-70 aria-disabled:cursor-not-allowed mt-2"
    >
      {loading ? (
        <>
          <Loader2 aria-hidden="true" className="h-5 w-5 animate-spin" />
          <span className="sr-only">Please wait</span>
        </>
      ) : (
        <>
          {children}
          <ArrowRight aria-hidden="true" className="h-4 w-4" />
        </>
      )}
    </button>
  );
}
