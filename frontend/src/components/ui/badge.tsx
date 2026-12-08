import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center whitespace-nowrap rounded-sm border px-sm py-xs font-label text-label-sm",
  {
    variants: {
      variant: {
        paid: "border-status-paid-border bg-status-paid-bg text-status-paid-text",
        pending: "border-status-pending-border bg-status-pending-bg text-status-pending-text",
        overdue: "border-status-overdue-border bg-status-overdue-bg text-status-overdue-text",
        scheduled: "border-status-scheduled-border bg-status-scheduled-bg text-status-scheduled-text",
        neutral: "border-border bg-surface-subtle text-text-secondary",
        primary: "border-primary-tint-border bg-primary-tint text-primary-tint-text",
      },
    },
    defaultVariants: {
      variant: "neutral",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return <span role="status" className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
