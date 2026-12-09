import { ShieldAlert } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

export function AccessDeniedPage() {
  return (
    <Card className="mx-auto mt-8 max-w-lg border-border-subtle bg-bg-surface">
      <CardContent className="flex flex-col items-center gap-4 py-10 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-danger-soft text-danger">
          <ShieldAlert className="h-6 w-6" strokeWidth={1.75} aria-hidden="true" />
        </div>
        <div className="space-y-1">
          <h2 className="font-heading text-heading-md font-semibold text-text-primary">
            You do not have access
          </h2>
          <p className="font-body text-body-md text-text-secondary">
            Your current role does not have permission to view this page. Contact a clinic
            administrator if you believe this is a mistake.
          </p>
        </div>
        <Button asChild variant="secondary">
          <Link to="/">Return to Dashboard</Link>
        </Button>
      </CardContent>
    </Card>
  );
}
