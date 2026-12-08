import * as React from "react";
import { cn } from "@/lib/utils";

export interface PageHeaderProps {
  title: string;
  description?: string;
  actions?: React.ReactNode;
  className?: string;
}

export function PageHeader({ title, description, actions, className }: PageHeaderProps) {
  return (
    <div
      className={cn(
        "flex flex-col justify-between gap-md md:flex-row md:items-center",
        className
      )}
    >
      <div className="flex flex-col gap-xs">
        <h2 className="font-title text-section-title text-text-primary">{title}</h2>
        {description ? (
          <p className="font-body text-body-md text-text-secondary">{description}</p>
        ) : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-sm">{actions}</div> : null}
    </div>
  );
}
