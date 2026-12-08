import * as React from "react";
import { cn } from "@/lib/utils";

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  error?: boolean;
}

const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, error, ...props }, ref) => {
    return (
      <textarea
        aria-invalid={error ? "true" : undefined}
        className={cn(
          "flex min-h-[96px] w-full rounded border bg-surface px-md py-sm text-body-md text-text-primary placeholder:text-text-muted transition-colors duration-state-change ease-state-change focus:outline-none focus:ring-1 disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:text-text-muted",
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
Textarea.displayName = "Textarea";

export { Textarea };
