import * as React from "react";
import { cn } from "@/lib/utils";

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  error?: boolean;
}

const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type = "text", error, ...props }, ref) => {
    return (
      <input
        type={type}
        aria-invalid={error ? "true" : undefined}
        className={cn(
          "flex h-10 w-full rounded border bg-surface px-md text-body-md text-text-primary placeholder:text-text-muted transition-colors duration-state-change ease-state-change focus:outline-none focus:ring-1 disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:text-text-muted",
          error
            ? "border-alert-danger-text focus:border-alert-danger-text focus:ring-alert-danger-text"
            : "border-border focus:border-primary focus:ring-primary",
          className
        )}
        ref={ref}
        {...props}
      />
    );
  }
);
Input.displayName = "Input";

export { Input };
