import { ShieldCheck, ShieldAlert } from "lucide-react";
import type { InsuranceSummary } from "@/api";
import { Badge } from "@/components/ui/badge";

export interface InsuranceSummaryBadgeProps {
  summary?: InsuranceSummary | null;
  className?: string;
}

/**
 * Compact read-only insurance badge rendered from `insurance_summary`
 * (insurer name + verified boolean only; safe for all roles including Dentist).
 */
export function InsuranceSummaryBadge({ summary, className }: InsuranceSummaryBadgeProps) {
  if (!summary) return null;

  return (
    <Badge
      variant={summary.verified ? "paid" : "pending"}
      className={className}
      title={
        summary.verified
          ? `${summary.provider_name} — Verified active insurance`
          : `${summary.provider_name} — Insurance not verified or expired`
      }
    >
      {summary.verified ? (
        <ShieldCheck className="mr-1 h-3 w-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
      ) : (
        <ShieldAlert className="mr-1 h-3 w-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
      )}
      <span>
        {summary.provider_name} · {summary.verified ? "Verified" : "Unverified"}
      </span>
    </Badge>
  );
}
