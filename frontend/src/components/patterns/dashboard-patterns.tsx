import * as React from "react";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

/* -------------------------------------------------------------------------- */
/* Pattern 1: Stat Card (white surface, crisp 1px border, tabular number)      */
/* -------------------------------------------------------------------------- */

export interface StatCardProps {
  label: string;
  value: string | number;
  context?: string;
  className?: string;
  compact?: boolean;
}

export function StatCard({ label, value, context, className, compact = false }: StatCardProps) {
  return (
    <article
      className={cn(
        "flex h-full flex-col gap-xs rounded border border-border bg-surface",
        compact ? "p-md" : "p-xl",
        className
      )}
    >
      <span className={cn("font-label text-text-secondary", compact ? "text-label-sm" : "text-label-lg")}>
        {label}
      </span>
      <span
        className={cn(
          "font-metric tabular-nums text-text-primary",
          compact ? "break-words text-xl font-semibold leading-6" : "text-metric-value"
        )}
      >
        {value}
      </span>
      {context ? (
        <span className="font-caption text-caption text-text-muted">{context}</span>
      ) : null}
    </article>
  );
}

/* -------------------------------------------------------------------------- */
/* Pattern 2: Quick Actions Grid (icon + label buttons in a clean 2-col grid) */
/* -------------------------------------------------------------------------- */

export interface QuickActionItem {
  id: string;
  label: string;
  icon: React.ReactNode;
  primary?: boolean;
  onClick?: () => void;
}

export interface QuickActionsGridProps {
  title?: string;
  actions: QuickActionItem[];
  className?: string;
}

export function QuickActionsGrid({
  title = "Quick actions",
  actions,
  className,
}: QuickActionsGridProps) {
  return (
    <section
      aria-label={title}
      className={cn("flex flex-col gap-md rounded border border-border bg-surface p-xl", className)}
    >
      <h3 className="font-title text-card-title text-text-primary">{title}</h3>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,11rem),1fr))] gap-sm">
        {actions.map((action) => (
          <button
            key={action.id}
            type="button"
            onClick={action.onClick}
            className={cn(
              "inline-flex min-h-10 w-full items-center justify-start gap-sm rounded px-md py-sm text-left font-label text-label-lg transition-colors duration-state-change ease-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2",
              action.primary
                ? "bg-primary text-on-primary hover:bg-primary-hover"
                : "border border-border bg-surface text-text-primary hover:bg-surface-subtle"
            )}
          >
            <span
              className={cn("shrink-0", action.primary ? "text-on-primary" : "text-text-secondary")}
              aria-hidden="true"
            >
              {action.icon}
            </span>
            <span className="min-w-0 break-words">{action.label}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* Pattern 3: Upcoming Appointments Panel (grouped by Today / Tomorrow)        */
/* -------------------------------------------------------------------------- */

export interface UpcomingAppointmentRow {
  id: string | number;
  time: string;
  patientName: string;
  reason: string;
  dentistName?: string;
  statusLabel: string;
  statusVariant: BadgeProps["variant"];
}

export interface UpcomingAppointmentGroup {
  dayLabel: string;
  items: UpcomingAppointmentRow[];
}

export interface UpcomingAppointmentsPanelProps {
  title?: string;
  groups: UpcomingAppointmentGroup[];
  className?: string;
}

export function UpcomingAppointmentsPanel({
  title = "Upcoming appointments",
  groups,
  className,
}: UpcomingAppointmentsPanelProps) {
  return (
    <section
      aria-label={title}
      className={cn("flex flex-col rounded border border-border bg-surface", className)}
    >
      <header className="flex items-center justify-between border-b border-border px-xl py-lg">
        <h3 className="font-title text-card-title text-text-primary">{title}</h3>
      </header>

      <div className="flex flex-col divide-y divide-border p-xl">
        {groups.map((group) => (
          <div key={group.dayLabel} className="flex flex-col gap-md py-md first:pt-0 last:pb-0">
            <h4 className="font-label text-label-sm uppercase tracking-wide text-text-secondary">
              {group.dayLabel}
            </h4>
            <ul className="flex flex-col gap-sm">
              {group.items.map((item) => (
                <li
                  key={item.id}
                  className="flex items-start justify-between gap-md rounded border border-border bg-background px-md py-sm"
                >
                  <div className="flex items-start gap-md min-w-0">
                    <span className="mt-0.5 shrink-0 font-body text-body-semibold tabular-nums text-text-primary">
                      {item.time}
                    </span>
                    <div className="flex min-w-0 flex-col">
                      <span className="truncate font-body text-body-medium text-text-primary">
                        {item.patientName}
                      </span>
                      <span className="truncate font-caption text-caption text-text-secondary">
                        {item.reason}
                        {item.dentistName ? ` · ${item.dentistName}` : ""}
                      </span>
                    </div>
                  </div>
                  <Badge variant={item.statusVariant} className="shrink-0">
                    {item.statusLabel}
                  </Badge>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
