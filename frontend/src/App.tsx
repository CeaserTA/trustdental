import * as React from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuthProvider, useAuth } from "@/context/auth-context";
import { can, type PermissionAction } from "@/lib/permissions";
import { AppShell } from "@/components/layout/app-shell";
import { ToastProvider } from "@/components/ui/toast";
import { ForgotPasswordPage } from "@/pages/forgot-password-page";
import { LoginPage } from "@/pages/login-page";
import { AccessDeniedPage, ModulePlaceholderPage } from "@/pages/module-placeholder-page";
import { AppointmentsPage } from "@/pages/appointments-page";
import { BillingPage } from "@/pages/billing-page";
import { InvoiceDetailPage } from "@/pages/invoice-detail-page";
import { PatientDetailPage } from "@/pages/patient-detail-page";
import { PatientsPage } from "@/pages/patients-page";
import { ResetPasswordPage } from "@/pages/reset-password-page";
import { StyleguidePage } from "@/pages/styleguide-page";
import { UsersPage } from "@/pages/users-page";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

function RequireAuth({ children }: { children: React.ReactNode }) {
  const { user, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <p className="font-body text-body-md text-text-secondary">Loading clinic workspace...</p>
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  }
  return <>{children}</>;
}

function RequirePermission({
  action,
  children,
}: {
  action: PermissionAction;
  children: React.ReactNode;
}) {
  const { user } = useAuth();
  if (!can(user?.role, action)) {
    return <AccessDeniedPage />;
  }
  return <>{children}</>;
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <AuthProvider>
          <BrowserRouter>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route path="/forgot-password" element={<ForgotPasswordPage />} />
              <Route path="/reset-password" element={<ResetPasswordPage />} />
              <Route
                element={
                  <RequireAuth>
                    <AppShell />
                  </RequireAuth>
                }
              >
                <Route
                  path="/"
                  element={
                    <ModulePlaceholderPage
                      title="Dashboard"
                      phase="Phase 8"
                      description="Role-specific clinic overview with stat cards, quick actions, and upcoming appointments."
                    />
                  }
                />
                <Route
                  path="/patients"
                  element={
                    <RequirePermission action="patients.view">
                      <PatientsPage />
                    </RequirePermission>
                  }
                />
                <Route
                  path="/patients/:id"
                  element={
                    <RequirePermission action="patients.view">
                      <PatientDetailPage />
                    </RequirePermission>
                  }
                />
                <Route
                  path="/appointments"
                  element={
                    <RequirePermission action="appointments.view">
                      <AppointmentsPage />
                    </RequirePermission>
                  }
                />
                <Route
                  path="/billing"
                  element={
                    <RequirePermission action="billing.view">
                      <BillingPage />
                    </RequirePermission>
                  }
                />
                <Route
                  path="/billing/invoices/:id"
                  element={
                    <RequirePermission action="billing.view">
                      <InvoiceDetailPage />
                    </RequirePermission>
                  }
                />
                <Route
                  path="/reports"
                  element={
                    <RequirePermission action="reports.view">
                      <ModulePlaceholderPage
                        title="Reports"
                        phase="Phase 6"
                        description="Expenses, daily cash summaries, revenue reports, and CSV/print exports."
                      />
                    </RequirePermission>
                  }
                />
                <Route
                  path="/sms"
                  element={
                    <RequirePermission action="sms.view_logs">
                      <ModulePlaceholderPage
                        title="SMS"
                        phase="Phase 7"
                        description="SMS templates, manual messages, delivery status logs, and automated reminders."
                      />
                    </RequirePermission>
                  }
                />
                <Route
                  path="/users"
                  element={
                    <RequirePermission action="users.manage">
                      <UsersPage />
                    </RequirePermission>
                  }
                />
                <Route
                  path="/settings"
                  element={
                    <RequirePermission action="settings.manage">
                      <ModulePlaceholderPage
                        title="Settings"
                        phase="Phase 7"
                        description="Clinic details, working hours, currency, discount approval limit, and audit logs."
                        showResetMockButton
                      />
                    </RequirePermission>
                  }
                />
                <Route path="/styleguide" element={<StyleguidePage />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Route>
            </Routes>
          </BrowserRouter>
        </AuthProvider>
      </ToastProvider>
    </QueryClientProvider>
  );
}

export default App;
