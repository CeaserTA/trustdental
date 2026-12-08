import * as React from "react";
import { Search, X } from "lucide-react";
import { cn } from "@/lib/utils";

export interface SearchInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "type" | "onChange"> {
  value: string;
  onChange: (value: string) => void;
  label?: string;
}

export const SearchInput = React.forwardRef<HTMLInputElement, SearchInputProps>(
  ({ value, onChange, label = "Search", placeholder = "Search...", className, ...props }, ref) => {
    return (
      <label className={cn("relative flex items-center", className)}>
        <span className="sr-only">{label}</span>
        <Search
          className="pointer-events-none absolute left-md h-4 w-4 text-text-muted"
          strokeWidth={1.75}
          aria-hidden="true"
        />
        <input
          ref={ref}
          type="search"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="h-10 w-full rounded border border-border bg-surface pl-2xl pr-2xl text-body-md text-text-primary placeholder:text-text-muted transition-colors duration-state-change ease-state-change focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:text-text-muted"
          {...props}
        />
        {value ? (
          <button
            type="button"
            onClick={() => onChange("")}
            aria-label="Clear search"
            className="absolute right-sm inline-flex h-6 w-6 items-center justify-center rounded-sm text-text-muted hover:bg-surface-subtle hover:text-text-primary"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          </button>
        ) : null}
      </label>
    );
  }
);
SearchInput.displayName = "SearchInput";
