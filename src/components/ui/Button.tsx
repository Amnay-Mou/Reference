import React from "react";
import { cn } from "@/lib/utils";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "outline" | "ghost" | "accent" | "link";
  size?: "sm" | "md" | "lg";
  pill?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = "primary", size = "md", pill = false, children, ...props }, ref) => {
    const baseStyles =
      "inline-flex items-center justify-center font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary disabled:pointer-events-none disabled:opacity-50 select-none whitespace-nowrap";

    const variants = {
      primary: "bg-brand-primary text-white hover:bg-brand-hover shadow-sm",
      secondary: "bg-surface-subtle text-text-primary hover:bg-border-light border border-border-neutral",
      outline: "border border-brand-primary text-brand-primary bg-white hover:bg-brand-light",
      ghost: "text-text-primary hover:bg-surface-subtle",
      accent: "bg-brand-accent text-white hover:opacity-95 shadow-sm",
      link: "text-brand-primary underline-offset-4 hover:underline p-0 h-auto",
    };

    const sizes = {
      sm: "h-8 px-3 text-xs gap-1.5",
      md: "h-9 px-4 text-sm gap-2",
      lg: "h-11 px-6 text-base gap-2.5",
    };

    return (
      <button
        ref={ref}
        className={cn(
          baseStyles,
          variants[variant],
          sizes[size],
          pill ? "rounded-pill" : "rounded-lg",
          className
        )}
        {...props}
      >
        {children}
      </button>
    );
  }
);

Button.displayName = "Button";
