import * as React from "react";
import * as LabelPrimitive from "@radix-ui/react-label";
import { cn } from "@/lib/utils";

export interface FormFieldProps {
  label: string;
  htmlFor?: string;
  required?: boolean;
  hint?: string;
  error?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

export function FormField({
  label,
  htmlFor,
  required,
  hint,
  error,
  action,
  children,
  className,
}: FormFieldProps) {
  return (
    <div className={cn("flex flex-col gap-xs", className)}>
      <div className="flex items-center justify-between gap-sm">
        <LabelPrimitive.Root
          htmlFor={htmlFor}
          className="font-label text-label-lg text-text-primary"
        >
          {label}
          {required ? (
            <span className="ml-xs text-alert-danger-text" aria-hidden="true">
              *
            </span>
          ) : null}
        </LabelPrimitive.Root>
        {action}
      </div>
      {children}
      {error ? (
        <p role="alert" className="font-caption text-caption text-alert-danger-text">
          {error}
        </p>
      ) : hint ? (
        <p className="font-caption text-caption text-text-muted">{hint}</p>
      ) : null}
    </div>
  );
}
