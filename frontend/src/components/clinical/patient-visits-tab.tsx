import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Calendar, ExternalLink, Lock, Pill, Plus, Printer, Stethoscope } from "lucide-react";
import { clinicalApi } from "@/api";
import { useAuth } from "@/context/auth-context";
import { formatDate, formatDateTime, formatUGX } from "@/lib/formatters";
import { VISIT_STATUS_LABELS, visitStatusVariant } from "@/lib/visit-utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";

interface PatientVisitsTabProps {
  patientId: number;
  canEdit: boolean;
}

export function PatientVisitsTab({ patientId, canEdit }: PatientVisitsTabProps) {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const recordVisitPath = `/patients/${patientId}/visits/new`;
  const apiBase = (import.meta.env.VITE_API_BASE_URL ?? "/api/v1").replace(/\/+$/, "");

  const visitsQuery = useQuery({
    queryKey: ["clinical", "visits", patientId],
    queryFn: () => clinicalApi.listVisits(patientId),
  });

  const visits = visitsQuery.data?.data ?? [];

  return (
    <div className="flex flex-col gap-lg">
      <div className="flex flex-wrap items-center justify-between gap-md">
        <div className="flex flex-col gap-xs">
          <h3 className="font-title text-section-title text-text-primary">Visit history</h3>
          {!canEdit ? (
            <p className="inline-flex items-center gap-xs font-caption text-caption text-text-secondary">
              <Lock className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>Read-only view for Receptionist.</span>
            </p>
          ) : null}
        </div>
        {isAdmin ? (
          <Button variant="secondary" asChild>
            <Link to={recordVisitPath}>
              <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              <span>Record historical visit</span>
            </Link>
          </Button>
        ) : null}
      </div>

      {visits.length === 0 ? (
        <EmptyState
          icon={<Stethoscope className="h-5 w-5" strokeWidth={1.75} />}
          title="No clinical visits recorded"
          description="Visits are created automatically when a patient is checked in at reception."
        />
      ) : (
        <div className="flex flex-col gap-md">
          {visits.map((visit) => {
            const performedServices = visit.services ?? [];
            const rxItems = visit.prescription?.items ?? [];
            const hasPrescription = Boolean(visit.prescription && rxItems.length > 0);

            return (
              <Card key={visit.id}>
                <CardHeader>
                  <div className="flex flex-col gap-xs">
                    <CardTitle>{visit.chief_complaint || "Clinical visit"}</CardTitle>
                    <span className="font-caption text-caption tabular-nums text-text-secondary">
                      {formatDateTime(visit.checked_in_at ?? visit.visited_at)} · {visit.dentist_name}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-xs">
                    {visit.teeth_treated ? (
                      <Badge variant="primary" className="tabular-nums">
                        Teeth: {visit.teeth_treated}
                      </Badge>
                    ) : null}
                    <Badge variant={visitStatusVariant(visit.status)}>
                      {VISIT_STATUS_LABELS[visit.status]}
                    </Badge>
                    {hasPrescription && visit.prescription ? (
                      <Button variant="secondary" size="sm" asChild>
                        <a
                          href={`${apiBase}/prescriptions/${visit.prescription.id}/pdf`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <Printer className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                          <span>Print Rx</span>
                        </a>
                      </Button>
                    ) : null}
                    <Button variant="secondary" size="sm" asChild>
                      <Link to={`/patients/${patientId}/visits/${visit.id}`}>
                        <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                        <span>{visit.status === "with_doctor" && canEdit ? "Open" : "View"}</span>
                      </Link>
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="flex flex-col gap-md">
                  <div className="grid grid-cols-1 gap-md md:grid-cols-2">
                    <div>
                      <p className="font-caption text-caption text-text-secondary">Diagnosis</p>
                      <p className="font-body text-body-medium text-text-primary">{visit.diagnosis || "—"}</p>
                    </div>
                    {visit.follow_up_date ? (
                      <div>
                        <p className="font-caption text-caption text-text-secondary">Follow-up date</p>
                        <p className="inline-flex items-center gap-xs font-body text-body-medium tabular-nums text-text-primary">
                          <Calendar className="h-3.5 w-3.5 text-text-muted" strokeWidth={1.75} aria-hidden="true" />
                          <span>{formatDate(visit.follow_up_date)}</span>
                        </p>
                      </div>
                    ) : null}
                    <div className="md:col-span-2">
                      <p className="font-caption text-caption text-text-secondary">Treatment notes</p>
                      <p className="font-body text-body-md text-text-primary">{visit.treatment_notes || "—"}</p>
                    </div>
                  </div>

                  {performedServices.length > 0 ? (
                    <div className="rounded border border-border bg-surface-subtle p-md">
                      <p className="mb-xs font-label text-label-sm uppercase text-text-secondary">
                        Services performed ({performedServices.length})
                      </p>
                      <ul className="divide-y divide-border">
                        {performedServices.map((svc) => (
                          <li
                            key={svc.id}
                            className="flex flex-wrap items-center justify-between gap-sm py-xs first:pt-0 last:pb-0 font-body text-body-md"
                          >
                            <span className="text-text-primary">
                              {svc.description}
                              {svc.tooth_number ? ` · Tooth ${svc.tooth_number}` : ""}
                              {svc.quantity > 1 ? ` × ${svc.quantity}` : ""}
                            </span>
                            <span className="tabular-nums text-text-secondary">
                              {formatUGX(svc.line_total)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}

                  {hasPrescription ? (
                    <div className="rounded border border-border bg-surface-subtle p-md">
                      <p className="mb-xs inline-flex items-center gap-xs font-label text-label-sm uppercase text-text-secondary">
                        <Pill className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                        <span>Prescription ({rxItems.length})</span>
                      </p>
                      <ul className="divide-y divide-border">
                        {rxItems.map((item) => (
                          <li
                            key={item.id}
                            className="flex flex-wrap items-center justify-between gap-sm py-xs first:pt-0 last:pb-0 font-body text-body-md"
                          >
                            <div className="flex flex-col">
                              <span className="font-medium text-text-primary">
                                {item.medicine_name}
                                {item.strength ? ` ${item.strength}` : ""} · {item.dose}, {item.frequency}
                                {item.duration_days ? ` × ${item.duration_days}d` : ""} (Qty {item.quantity})
                              </span>
                              {item.instructions ? (
                                <span className="font-caption text-caption text-text-secondary">
                                  {item.instructions}
                                </span>
                              ) : null}
                            </div>
                            <div className="flex items-center gap-xs">
                              <Badge variant={item.supplied_by_clinic ? "paid" : "neutral"}>
                                {item.supplied_by_clinic ? "Supplied by clinic" : "Buy elsewhere"}
                              </Badge>
                              {item.supplied_by_clinic ? (
                                <span className="tabular-nums text-text-secondary">
                                  {formatUGX(item.line_total)}
                                </span>
                              ) : null}
                            </div>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
