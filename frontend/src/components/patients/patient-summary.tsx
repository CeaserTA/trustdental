import { useQuery } from "@tanstack/react-query";
import { AlertCircle, RefreshCw } from "lucide-react";
import { patientsApi } from "@/api";
import { useAuth } from "@/context/auth-context";
import { formatUGX } from "@/lib/formatters";
import { cn } from "@/lib/utils";

export type SummaryTileKey =
  | "registered_this_month"
  | "outstanding_balance"
  | "due_for_recall"
  | "no_upcoming"
  | "insured";

interface PatientSummaryProps {
  activeTile: SummaryTileKey | null;
  onSelectTile: (tile: SummaryTileKey) => void;
}

export function PatientSummary({ activeTile, onSelectTile }: PatientSummaryProps) {
  const { user } = useAuth();

  const summaryQuery = useQuery({
    queryKey: ["patients", "summary", user?.role],
    queryFn: () => patientsApi.summary(),
    staleTime: 60_000,
  });

  if (summaryQuery.isPending) {
    return (
      <section aria-label="Patient summary" className="grid grid-cols-1 gap-md sm:grid-cols-2 lg:grid-cols-5">
        {Array.from({ length: 5 }).map((_, i) => (
          <div
            key={i}
            className="h-28 animate-pulse rounded border border-border bg-surface p-md"
            aria-hidden="true"
          >
            <div className="h-3 w-24 rounded bg-surface-subtle" />
            <div className="mt-md h-7 w-16 rounded bg-surface-subtle" />
            <div className="mt-sm h-3 w-32 rounded bg-surface-subtle" />
          </div>
        ))}
      </section>
    );
  }

  if (summaryQuery.isError || !summaryQuery.data?.data) {
    return (
      <div
        role="status"
        className="flex items-center justify-between gap-md rounded border border-border bg-surface px-lg py-md font-body text-body-md text-text-secondary"
      >
        <div className="flex items-center gap-sm">
          <AlertCircle className="h-4 w-4 shrink-0 text-text-muted" strokeWidth={1.75} aria-hidden="true" />
          <span>Could not load patient summary right now.</span>
        </div>
        <button
          type="button"
          onClick={() => void summaryQuery.refetch()}
          className="inline-flex items-center gap-xs font-label text-label-sm text-primary hover:underline"
        >
          <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          <span>Retry</span>
        </button>
      </div>
    );
  }

  const { tiles } = summaryQuery.data.data;

  interface TileDef {
    key: SummaryTileKey;
    label: string;
    value: string | number;
    context: string;
  }

  const tileList: TileDef[] = [
    {
      key: "registered_this_month",
      label: "Total patients",
      value: tiles.total_patients,
      context: `+${tiles.registered_this_month} this month (last month: ${tiles.registered_last_month})`,
    },
  ];

  if (tiles.with_outstanding_balance !== undefined) {
    tileList.push({
      key: "outstanding_balance",
      label: "With outstanding balance",
      value: tiles.with_outstanding_balance,
      context: formatUGX(tiles.outstanding_balance_total ?? 0),
    });
  }

  if (tiles.due_for_recall !== undefined) {
    tileList.push({
      key: "due_for_recall",
      label: "Due for recall",
      value: tiles.due_for_recall,
      context: `Last visit over ${tiles.recall_months ?? 6} months ago`,
    });
  }

  if (tiles.no_upcoming_appointment !== undefined) {
    tileList.push({
      key: "no_upcoming",
      label: "No upcoming appointment",
      value: tiles.no_upcoming_appointment,
      context: "No scheduled, confirmed or checked-in visit",
    });
  }

  if (tiles.insured_count !== undefined) {
    tileList.push({
      key: "insured",
      label: "Insured vs self-pay",
      value: `${tiles.insured_count} insured`,
      context: `${tiles.self_pay_count ?? 0} self-pay`,
    });
  }

  return (
    <section
      aria-label="Patient summary"
      className={cn(
        "grid grid-cols-1 gap-md sm:grid-cols-2",
        tileList.length >= 5 ? "lg:grid-cols-5" : "lg:grid-cols-3"
      )}
    >
      {tileList.map((tile) => {
        const active = activeTile === tile.key;
        return (
          <button
            key={tile.key}
            type="button"
            onClick={() => onSelectTile(tile.key)}
            aria-pressed={active}
            className={cn(
              "flex min-w-0 flex-col justify-between gap-sm rounded border bg-surface p-md text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
              active
                ? "border-primary bg-primary-tint/30"
                : "border-border hover:border-border-strong hover:bg-surface-subtle/40"
            )}
          >
            <span className="font-label text-label-sm text-text-secondary">{tile.label}</span>
            <span className="truncate font-display text-kpi-number tabular-nums text-text-primary">
              {tile.value}
            </span>
            <span className="truncate font-caption text-caption text-text-secondary">
              {tile.context}
            </span>
          </button>
        );
      })}
    </section>
  );
}
