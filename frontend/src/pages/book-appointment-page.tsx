import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { AppointmentForm } from "@/components/appointments/appointment-form";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { parseAppointmentDate } from "@/lib/appointment-utils";

export function BookAppointmentPage() {
  const { state } = useLocation();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const fromDashboard = state?.fromDashboard === true;
  const defaultDate = parseAppointmentDate(params.get("date"));
  const calendarParams = new URLSearchParams();
  const view = params.get("view");
  if (defaultDate) calendarParams.set("date", defaultDate);
  if (view) calendarParams.set("view", view);
  const appointmentsPath = calendarParams.size > 0 ? `/appointments?${calendarParams}` : "/appointments";
  const returnPath = fromDashboard ? "/" : appointmentsPath;
  const returnLabel = fromDashboard ? "Back to dashboard" : "Back to appointments";
  const returnToSource = () => navigate(returnPath, { replace: true });

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-lg">
      <PageHeader
        title="Book appointment"
        description="Schedule a patient visit with an available dentist."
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
          <AppointmentForm defaultDate={defaultDate} onCancel={returnToSource} onSaved={returnToSource} />
        </CardContent>
      </Card>
    </div>
  );
}
