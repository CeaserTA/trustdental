import * as React from "react";
import { Link } from "react-router-dom";
import { Palette, RotateCcw, ShieldAlert } from "lucide-react";
import { settingsApi, hasAnyMockedModule } from "@/api";
import { useAuth } from "@/context/auth-context";
import { ROLE_LABELS } from "@/lib/permissions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { PageHeader } from "@/components/ui/page-header";
import { useToast } from "@/components/ui/toast";

export interface ModulePlaceholderPageProps {
  title: string;
  phase: string;
  description: string;
  showResetMockButton?: boolean;
}

export function ModulePlaceholderPage({
  title,
  phase,
  description,
  showResetMockButton = false,
}: ModulePlaceholderPageProps) {
  const { user } = useAuth();
  const { toast } = useToast();
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const [resetting, setResetting] = React.useState(false);

  const handleResetDemo = async () => {
    setResetting(true);
    try {
      await settingsApi.resetMockData();
      toast({
        variant: "success",
        title: "Demo data reset",
        description: "The local mock database has been restored to initial Ugandan seed data.",
      });
    } catch {
      toast({
        variant: "error",
        title: "Could not reset demo data",
        description: "Only Admin users can reset demo data in mock mode.",
      });
    } finally {
      setResetting(false);
      setConfirmOpen(false);
    }
  };

  return (
    <div className="flex flex-col gap-xl">
      <PageHeader
        title={title}
        description={description}
        actions={
          <Button variant="secondary" asChild>
            <Link to="/styleguide">
              <Palette className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              <span>Open style guide</span>
            </Link>
          </Button>
        }
      />

      <Card>
        <CardHeader>
          <CardTitle>Module scheduled for {phase}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-md">
          <p className="font-body text-body-md text-text-secondary">
            Phase 0 establishes the application shell, design system, API contract, and mock layer.
            This module screen will be implemented in {phase} after Phase 0 sign-off.
          </p>
          {user ? (
            <p className="font-caption text-caption text-text-muted">
              Signed in as <strong className="text-text-primary">{user.name}</strong> (
              {ROLE_LABELS[user.role]}). Navigation items reflect this role&apos;s permissions.
            </p>
          ) : null}

          {showResetMockButton && hasAnyMockedModule() ? (
            <div className="mt-sm border-t border-border pt-lg">
              <Button variant="secondary" onClick={() => setConfirmOpen(true)}>
                <RotateCcw className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>Reset demo data</span>
              </Button>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Reset demo data?"
        description="This restores all mock patients, appointments, invoices, and settings in your browser back to the initial Ugandan demo seed."
        confirmLabel="Reset demo data"
        destructive
        isLoading={resetting}
        onConfirm={handleResetDemo}
      />
    </div>
  );
}

export function AccessDeniedPage() {
  return (
    <Card>
      <CardContent className="flex flex-col items-start gap-md py-2xl">
        <div className="flex items-center gap-sm text-alert-danger-text">
          <ShieldAlert className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
          <h2 className="font-title text-section-title">You do not have access</h2>
        </div>
        <p className="font-body text-body-md text-text-secondary">
          Your role does not have permission to view this page. Contact the clinic administrator if
          you believe this is an error.
        </p>
        <Button variant="secondary" asChild>
          <Link to="/">Return to dashboard</Link>
        </Button>
      </CardContent>
    </Card>
  );
}
