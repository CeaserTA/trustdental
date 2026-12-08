import * as React from "react";
import { Calendar } from "lucide-react";
import { cn } from "@/lib/utils";

export interface DatePickerProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "type" | "value" | "onChange"> {
  value: string;
  onChange: (isoDate: string) => void;
  error?: boolean;
}

export const DatePicker = React.forwardRef<HTMLInputElement, DatePickerProps>(
  ({ value, onChange, error, className, ...props }, ref) => {
    return (
      <div className={cn("relative flex items-center", className)}>
        <Calendar
          className="pointer-events-none absolute left-md h-4 w-4 text-text-muted"
          strokeWidth={1.75}
          aria-hidden="true"
        />
        <input
          ref={ref}
          type="date"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={error ? "true" : undefined}
          className={cn(
            "h-10 w-full rounded border bg-surface pl-2xl pr-md font-body text-body-md tabular-nums text-text-primary transition-colors duration-state-change ease-state-change focus:outline-none focus:ring-1 disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:text-text-muted",
            error
              ? "border-alert-danger-text focus:border-alert-danger-text focus:ring-alert-danger-text"
              : "border-border focus:border-primary focus:ring-primary"
          )}
          {...props}
        />
      </div>
    );
  }
);
DatePicker.displayName = "DatePicker";
