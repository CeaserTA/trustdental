import { Link, useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { AppointmentForm } from "@/components/appointments/appointment-form";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";

export function BookAppointmentPage() {
  const { state } = useLocation();
  const navigate = useNavigate();
  const fromDashboard = state?.fromDashboard === true;
  const returnPath = fromDashboard ? "/" : "/appointments";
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
          <AppointmentForm onCancel={returnToSource} onSaved={returnToSource} />
        </CardContent>
      </Card>
    </div>
  );
}
