import * as React from "react";
import { Inbox } from "lucide-react";
import { cn } from "@/lib/utils";

export interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
  className?: string;
}

export function EmptyState({ icon, title, description, action, className }: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-md rounded border border-border bg-surface px-xl py-2xl text-center",
        className
      )}
    >
      <div className="flex h-10 w-10 items-center justify-center rounded border border-border bg-surface-subtle text-text-secondary">
        {icon ?? <Inbox className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />}
      </div>
      <div className="flex max-w-md flex-col gap-xs">
        <h3 className="font-title text-card-title text-text-primary">{title}</h3>
        <p className="font-body text-body-md text-text-secondary">{description}</p>
      </div>
      {action ? <div className="mt-xs">{action}</div> : null}
    </div>
  );
}
