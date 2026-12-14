import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Calendar, Lock, Plus, Stethoscope } from "lucide-react";
import { clinicalApi } from "@/api";
import { formatDate, formatDateTime } from "@/lib/formatters";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";

interface PatientVisitsTabProps {
  patientId: number;
  canEdit: boolean;
}

export function PatientVisitsTab({ patientId, canEdit }: PatientVisitsTabProps) {
  const recordVisitPath = `/patients/${patientId}/visits/new`;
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
        {canEdit ? (
          <Button variant="primary" asChild>
            <Link to={recordVisitPath}>
              <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              <span>Record visit</span>
            </Link>
          </Button>
        ) : null}
      </div>

      {visits.length === 0 ? (
        <EmptyState
          icon={<Stethoscope className="h-5 w-5" strokeWidth={1.75} />}
          title="No clinical visits recorded"
          description="Record a visit from a checked-in appointment or manually to track complaints, diagnoses, and treatment notes."
          action={
            canEdit ? (
              <Button variant="primary" asChild>
                <Link to={recordVisitPath}>
                  <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  <span>Record visit</span>
                </Link>
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="flex flex-col gap-md">
          {visits.map((visit) => (
            <Card key={visit.id}>
              <CardHeader>
                <div className="flex flex-col gap-xs">
                  <CardTitle>{visit.chief_complaint}</CardTitle>
                  <span className="font-caption text-caption tabular-nums text-text-secondary">
                    {formatDateTime(visit.visited_at)} · {visit.dentist_name}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-xs">
                  {visit.teeth_treated ? (
                    <Badge variant="primary" className="tabular-nums">
                      Teeth: {visit.teeth_treated}
                    </Badge>
                  ) : null}
                  <Badge variant="paid">Completed</Badge>
                </div>
              </CardHeader>
              <CardContent className="grid grid-cols-1 gap-md md:grid-cols-2">
                <div>
                  <p className="font-caption text-caption text-text-secondary">Diagnosis</p>
                  <p className="font-body text-body-medium text-text-primary">{visit.diagnosis}</p>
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
                  <p className="font-body text-body-md text-text-primary">{visit.treatment_notes}</p>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
