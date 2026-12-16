import * as React from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, ChevronDown, ChevronRight, ExternalLink, RefreshCw, ShieldAlert } from "lucide-react";
import { patientsApi, type PatientSummaryBreakdownItem } from "@/api";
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

function BreakdownGroup({ title, items }: { title: string; items: PatientSummaryBreakdownItem[] }) {
  const max = Math.max(1, ...items.map((i) => i.count));
  const total = items.reduce((sum, i) => sum + i.count, 0);

  return (
    <div className="flex flex-col gap-sm">
      <h3 className="font-label text-label-sm text-text-secondary">{title}</h3>
      <ul className="flex flex-col gap-xs">
        {items.map((item) => {
          const widthPct = item.count === 0 ? 0 : Math.max(4, Math.round((item.count / max) * 100));
          const sharePct = total > 0 ? Math.round((item.count / total) * 100) : 0;
          return (
            <li key={item.label} className="flex flex-col gap-0.5">
              <div className="flex items-center justify-between gap-sm font-caption text-caption">
                <span className="truncate text-text-primary">{item.label}</span>
                <span className="shrink-0 tabular-nums text-text-secondary">
                  {item.count} ({sharePct}%)
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-sm bg-surface-subtle">
                <div
                  className="h-full rounded-sm bg-[#2563EB]"
                  style={{ width: `${widthPct}%` }}
                  aria-hidden="true"
                />
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function PatientSummary({ activeTile, onSelectTile }: PatientSummaryProps) {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const [breakdownOpen, setBreakdownOpen] = React.useState(false);
  const [dataQualityOpen, setDataQualityOpen] = React.useState(false);

  const summaryQuery = useQuery({
    queryKey: ["patients", "summary", user?.role],
    queryFn: () => patientsApi.summary(),
    staleTime: 60_000,
  });

  const dataQualityQuery = useQuery({
    queryKey: ["patients", "data-quality"],
    queryFn: () => patientsApi.dataQuality(),
    enabled: isAdmin && dataQualityOpen,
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

  const { tiles, breakdown } = summaryQuery.data.data;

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

  const hasBreakdown = Boolean(
    breakdown.age_groups || breakdown.gender || breakdown.insurance || breakdown.registration_source
  );

  const dq = dataQualityQuery.data?.data;

  return (
    <div className="flex flex-col gap-md">
      {/* Summary tiles matching dashboard StatCard styling */}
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

      {/* Collapsed-by-default Breakdown panel + Admin-only Data Quality toggle */}
      <div className="flex flex-col gap-sm">
        <div className="flex flex-wrap items-center gap-md">
          {hasBreakdown ? (
            <button
              type="button"
              onClick={() => setBreakdownOpen((v) => !v)}
              aria-expanded={breakdownOpen}
              className="inline-flex items-center gap-xs font-label text-label-sm text-text-secondary hover:text-text-primary"
            >
              {breakdownOpen ? (
                <ChevronDown className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <ChevronRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              )}
              <span>Breakdown</span>
            </button>
          ) : null}

          {isAdmin ? (
            <button
              type="button"
              onClick={() => setDataQualityOpen((v) => !v)}
              aria-expanded={dataQualityOpen}
              className="inline-flex items-center gap-xs font-label text-label-sm text-text-secondary hover:text-text-primary"
            >
              {dataQualityOpen ? (
                <ChevronDown className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <ChevronRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              )}
              <ShieldAlert className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>Data quality report</span>
            </button>
          ) : null}
        </div>

        {breakdownOpen && hasBreakdown ? (
          <section
            aria-label="Patient breakdown"
            className="grid grid-cols-1 gap-xl rounded border border-border bg-surface p-lg md:grid-cols-2 xl:grid-cols-4"
          >
            {breakdown.age_groups ? (
              <BreakdownGroup title="Age groups" items={breakdown.age_groups} />
            ) : null}
            {breakdown.gender ? <BreakdownGroup title="Gender" items={breakdown.gender} /> : null}
            {breakdown.insurance ? (
              <BreakdownGroup title="Insurance" items={breakdown.insurance} />
            ) : null}
            {breakdown.registration_source ? (
              <BreakdownGroup title="Registration source" items={breakdown.registration_source} />
            ) : null}
          </section>
        ) : null}

        {isAdmin && dataQualityOpen ? (
          <section
            aria-label="Patient data quality report"
            className="flex flex-col gap-lg rounded border border-border bg-surface p-lg"
          >
            <div className="flex items-center justify-between gap-sm">
              <div>
                <h2 className="font-title text-card-title text-text-primary">
                  Data quality report (read-only)
                </h2>
                <p className="font-caption text-caption text-text-secondary">
                  Lists patients with invalid Ugandan phone numbers or possible duplicates. No records are modified automatically.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void dataQualityQuery.refetch()}
                className="inline-flex items-center gap-xs font-label text-label-sm text-primary hover:underline"
              >
                <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>Refresh</span>
              </button>
            </div>

            {dataQualityQuery.isPending ? (
              <p className="font-body text-body-md text-text-secondary">Checking patient records...</p>
            ) : dataQualityQuery.isError ? (
              <p className="font-body text-body-md text-alert-danger-text">
                Could not load data quality report.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-lg lg:grid-cols-2">
                <div className="flex flex-col gap-xs">
                  <h3 className="font-label text-label-sm text-text-secondary">
                    Invalid phone numbers ({dq?.invalid_phones.length ?? 0})
                  </h3>
                  {(dq?.invalid_phones.length ?? 0) === 0 ? (
                    <p className="font-body text-body-md text-text-muted">None found.</p>
                  ) : (
                    <ul className="divide-y divide-border rounded border border-border">
                      {dq!.invalid_phones.map((p) => (
                        <li
                          key={p.id}
                          className="flex items-center justify-between gap-sm px-md py-sm font-body text-body-md"
                        >
                          <div className="min-w-0">
                            <span className="font-body text-body-medium text-text-primary">
                              {p.full_name}
                            </span>{" "}
                            <span className="font-caption text-caption tabular-nums text-text-secondary">
                              ({p.patient_number}) · {p.phone}
                            </span>
                          </div>
                          <Link
                            to={`/patients/${p.id}`}
                            className="inline-flex shrink-0 items-center gap-xs font-label text-label-sm text-primary hover:underline"
                          >
                            <span>Open</span>
                            <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} />
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="flex flex-col gap-xs">
                  <h3 className="font-label text-label-sm text-text-secondary">
                    Possible duplicates ({dq?.possible_duplicates.length ?? 0})
                  </h3>
                  {(dq?.possible_duplicates.length ?? 0) === 0 ? (
                    <p className="font-body text-body-md text-text-muted">None found.</p>
                  ) : (
                    <ul className="divide-y divide-border rounded border border-border">
                      {dq!.possible_duplicates.map((pair, idx) => (
                        <li key={idx} className="flex flex-col gap-xs px-md py-sm">
                          <span className="font-caption text-caption text-status-pending-text">
                            {pair.reason}
                          </span>
                          <div className="flex flex-wrap items-center gap-md font-body text-body-md">
                            {pair.patients.map((p) => (
                              <Link
                                key={p.id}
                                to={`/patients/${p.id}`}
                                className="text-primary hover:underline"
                              >
                                {p.full_name} ({p.patient_number} · {p.phone})
                              </Link>
                            ))}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}
          </section>
        ) : null}
      </div>
    </div>
  );
}
