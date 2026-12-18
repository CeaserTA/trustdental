import { useQuery } from "@tanstack/react-query";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { patientsApi } from "@/api";
import { AppointmentForm } from "@/components/appointments/appointment-form";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { parseAppointmentDate } from "@/lib/appointment-utils";

interface BookLocationState {
  fromDashboard?: boolean;
  lockedPatient?: { id: number; full_name: string; patient_number: string };
}

export function BookAppointmentPage() {
  const location = useLocation();
  const state = (location.state ?? null) as BookLocationState | null;
  const [params] = useSearchParams();
  const navigate = useNavigate();

  const fromDashboard = state?.fromDashboard === true;
  const defaultDate = parseAppointmentDate(params.get("date"));
  const rawTime = params.get("time");
  const defaultStartTime = rawTime && /^\d{2}:\d{2}$/.test(rawTime) ? rawTime : undefined;
  const rawDentistId = Number(params.get("dentist_id"));
  const defaultDentistId = Number.isInteger(rawDentistId) && rawDentistId > 0 ? rawDentistId : undefined;
  const initialOverride = params.get("override") === "1";

  const rawPatientId = Number(params.get("patient_id"));
  const patientIdFromQuery = Number.isInteger(rawPatientId) && rawPatientId > 0 ? rawPatientId : undefined;
  const stateLockedPatient = state?.lockedPatient;

  const patientQuery = useQuery({
    queryKey: ["patients", patientIdFromQuery],
    queryFn: () => patientsApi.get(patientIdFromQuery!),
    enabled: Boolean(patientIdFromQuery && !stateLockedPatient),
  });

  const lockedPatient =
    stateLockedPatient ??
    (patientQuery.data?.data
      ? {
          id: patientQuery.data.data.id,
          full_name: patientQuery.data.data.full_name,
          patient_number: patientQuery.data.data.patient_number,
        }
      : null);

  const calendarParams = new URLSearchParams();
  const view = params.get("view");
  if (defaultDate) calendarParams.set("date", defaultDate);
  if (view) calendarParams.set("view", view);
  const appointmentsPath = calendarParams.size > 0 ? `/appointments?${calendarParams}` : "/appointments";

  const patientReturnId = lockedPatient?.id ?? patientIdFromQuery;
  const returnPath = patientReturnId
    ? `/patients/${patientReturnId}`
    : fromDashboard
      ? "/"
      : appointmentsPath;
  const returnLabel = patientReturnId
    ? "Back to patient"
    : fromDashboard
      ? "Back to dashboard"
      : "Back to appointments";
  const returnToSource = () => navigate(returnPath, { replace: true });

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-lg">
      <PageHeader
        title="Book appointment"
        description={
          lockedPatient
            ? `Schedule a visit for ${lockedPatient.full_name} (${lockedPatient.patient_number}).`
            : "Schedule a patient visit with an available dentist."
        }
        actions={
          <Button variant="secondary" asChild>
            <Link to={returnPath} replace>
              <ArrowLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              {returnLabel}
            </Link>
          </Button>
        }
      />
      <Card>
        <CardContent>
          <AppointmentForm
            lockedPatient={lockedPatient}
            defaultDate={defaultDate}
            defaultStartTime={defaultStartTime}
            defaultDentistId={defaultDentistId}
            initialOverride={initialOverride}
            onCancel={returnToSource}
            onSaved={returnToSource}
          />
        </CardContent>
      </Card>
    </div>
  );
}
