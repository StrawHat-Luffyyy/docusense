import { cva, type VariantProps } from "class-variance-authority";
import { twMerge } from "tailwind-merge";

/** Button looks, also for links that act as one. */
export const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded font-medium transition-colors active:translate-y-px disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        /** The one main action in a view */
        primary:
          "bg-marker text-marker-foreground hover:bg-[color-mix(in_oklab,var(--marker)_88%,var(--marker-foreground))]",
        secondary: "border border-input bg-card text-foreground hover:bg-muted",
        ghost: "text-muted-foreground hover:bg-muted hover:text-foreground",
        danger:
          "border border-destructive bg-card text-destructive hover:bg-destructive/10",
      },
      size: {
        sm: "h-8 px-3 text-sm",
        md: "h-10 px-4 text-sm",
        lg: "h-12 px-5 text-base",
        icon: "size-9",
      },
    },
    defaultVariants: { variant: "secondary", size: "md" },
  },
);

export function Button({
  variant,
  size,
  className,
  type = "button",
  ...props
}: React.ComponentProps<"button"> & VariantProps<typeof buttonVariants>) {
  return (
    <button
      type={type}
      className={twMerge(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
}

/** An action that sits inside or next to text. */
export const textButtonClass =
  "font-medium text-foreground underline decoration-input underline-offset-4 hover:decoration-foreground disabled:opacity-50";
