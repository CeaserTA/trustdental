import * as React from "react";
import { parseUGX } from "@/lib/formatters";
import { cn } from "@/lib/utils";

export interface MoneyInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "type" | "value" | "onChange"> {
  value: number;
  onChange: (wholeShillings: number) => void;
  currency?: string;
  error?: boolean;
}

export const MoneyInput = React.forwardRef<HTMLInputElement, MoneyInputProps>(
  ({ value, onChange, currency = "UGX", error, className, disabled, ...props }, ref) => {
    const formatted = value === 0 ? "" : Math.round(value).toLocaleString("en-UG");

    return (
      <div className={cn("relative flex items-center", className)}>
        <span className="pointer-events-none absolute left-md select-none font-label text-label-sm text-text-secondary">
          {currency}
        </span>
        <input
          ref={ref}
          type="text"
          inputMode="numeric"
          disabled={disabled}
          aria-invalid={error ? "true" : undefined}
          value={formatted}
          onChange={(e) => {
            const parsed = parseUGX(e.target.value);
            onChange(Math.max(0, parsed));
          }}
          placeholder="0"
          className={cn(
            "h-10 w-full rounded border bg-surface pl-[52px] pr-md text-right font-body text-body-md tabular-nums text-text-primary placeholder:text-text-muted transition-colors duration-state-change ease-state-change focus:outline-none focus:ring-1 disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:text-text-muted",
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
MoneyInput.displayName = "MoneyInput";
