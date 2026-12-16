import * as React from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, ChevronDown, ChevronUp, ExternalLink, RefreshCw } from "lucide-react";
import { patientsApi } from "@/api";
import { useAuth } from "@/context/auth-context";
import { Badge } from "@/components/ui/badge";

export function DataQualityBar() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const [expanded, setExpanded] = React.useState(false);

  const dataQualityQuery = useQuery({
    queryKey: ["patients", "data-quality"],
    queryFn: () => patientsApi.dataQuality(),
    enabled: isAdmin,
    staleTime: 60_000,
  });

  if (!isAdmin) {
    return null;
  }

  const dq = dataQualityQuery.data?.data;
  const invalidCount = dq?.invalid_phones.length ?? 0;
  const dupCount = dq?.possible_duplicates.length ?? 0;

  return (
    <section aria-label="Data quality" className="rounded border border-border bg-surface">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="flex w-full flex-wrap items-center justify-between gap-sm px-md py-sm text-left hover:bg-surface-subtle/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <div className="flex flex-wrap items-center gap-sm">
          <AlertCircle className="h-4 w-4 text-text-secondary" strokeWidth={1.75} aria-hidden="true" />
          <span className="font-body text-body-medium text-text-primary">Data quality</span>
          {dataQualityQuery.isPending ? (
            <span className="font-caption text-caption text-text-muted">Checking...</span>
          ) : dataQualityQuery.isError ? (
            <span className="font-caption text-caption text-text-muted">Unavailable</span>
          ) : (
            <>
              <Badge variant="pending">
                {invalidCount} invalid phone number{invalidCount === 1 ? "" : "s"}
              </Badge>
              <Badge variant="neutral">
                {dupCount} possible duplicate{dupCount === 1 ? "" : "s"}
              </Badge>
            </>
          )}
        </div>

        {expanded ? (
          <ChevronUp className="h-4 w-4 shrink-0 text-text-secondary" strokeWidth={1.75} aria-hidden="true" />
        ) : (
          <ChevronDown className="h-4 w-4 shrink-0 text-text-secondary" strokeWidth={1.75} aria-hidden="true" />
        )}
      </button>

      {expanded ? (
        <div className="flex flex-col gap-lg border-t border-border p-lg">
          <div className="flex items-center justify-between gap-sm">
            <p className="font-caption text-caption text-text-secondary">
              Lists patients with invalid Ugandan phone numbers or possible duplicates. No records are modified automatically.
            </p>
            <button
              type="button"
              onClick={() => void dataQualityQuery.refetch()}
              className="inline-flex shrink-0 items-center gap-xs font-label text-label-sm text-primary hover:underline"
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
                  Invalid phone numbers ({invalidCount})
                </h3>
                {invalidCount === 0 ? (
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
                  Possible duplicates ({dupCount})
                </h3>
                {dupCount === 0 ? (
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
        </div>
      ) : null}
    </section>
  );
}
