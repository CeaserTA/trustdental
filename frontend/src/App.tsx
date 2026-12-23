import * as React from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuthProvider, useAuth } from "@/context/auth-context";
import { can, type PermissionAction } from "@/lib/permissions";
import { AppShell } from "@/components/layout/app-shell";
import { ToastProvider } from "@/components/ui/toast";
import { DashboardPage } from "@/pages/dashboard-page";
import { ForgotPasswordPage } from "@/pages/forgot-password-page";
import { LoginPage } from "@/pages/login-page";
import { AccessDeniedPage } from "@/pages/access-denied-page";
import { AppointmentsPage } from "@/pages/appointments-page";
import { BookAppointmentPage } from "@/pages/book-appointment-page";
import { BillingPage } from "@/pages/billing-page";
import { InvoiceDetailPage } from "@/pages/invoice-detail-page";
import { PatientDetailPage } from "@/pages/patient-detail-page";
import { PatientRegisterPage } from "@/pages/patient-register-page";
import { PatientsPage } from "@/pages/patients-page";
import { RecordVisitPage } from "@/pages/record-visit-page";
import { AddPrescriptionPage } from "@/pages/add-prescription-page";
import { VisitBillingPage } from "@/pages/visit-billing-page";
import { ReportsPage } from "@/pages/reports-page";
import { ResetPasswordPage } from "@/pages/reset-password-page";
import { SettingsPage } from "@/pages/settings-page";
import { SmsPage } from "@/pages/sms-page";
import { UsersPage } from "@/pages/users-page";
import { BookingRequestsPage } from "@/pages/booking-requests-page";
import { WebsiteAdminPage } from "@/pages/website-admin-page";
import { bookingRequestsEnabled } from "@/api/booking-requests";
import { websiteAdminEnabled } from "@/api/website-admin";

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
                <Route path="/" element={<DashboardPage />} />
                <Route path="/booking-requests" element={
                  <RequirePermission action="booking_requests.view">
                    {bookingRequestsEnabled() ? <BookingRequestsPage /> : <AccessDeniedPage />}
                  </RequirePermission>
                } />
                <Route path="/website/:section?" element={
                  <RequirePermission action="website.manage">
                    {websiteAdminEnabled() ? <WebsiteAdminPage /> : <AccessDeniedPage />}
                  </RequirePermission>
                } />
                <Route
                  path="/patients"
                  element={
                    <RequirePermission action="patients.view">
                      <PatientsPage />
                    </RequirePermission>
                  }
                />
                <Route
                  path="/patients/new"
                  element={
                    <RequirePermission action="patients.create">
                      <PatientRegisterPage />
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
                  path="/patients/:id/visits/new"
                  element={
                    <RequirePermission action="clinical.records.edit">
                      <RecordVisitPage />
                    </RequirePermission>
                  }
                />
                <Route
                  path="/patients/:id/visits/:visitId/prescription/add"
                  element={
                    <RequirePermission action="clinical.records.edit">
                      <AddPrescriptionPage />
                    </RequirePermission>
                  }
                />
                <Route
                  path="/patients/:id/visits/:visitId"
                  element={
                    <RequirePermission action="clinical.records.view">
                      <RecordVisitPage />
                    </RequirePermission>
                  }
                />
                <Route path="/visits/:visitId/billing" element={<VisitBillingPage />} />
                <Route
                  path="/appointments"
                  element={
                    <RequirePermission action="appointments.view">
                      <AppointmentsPage />
                    </RequirePermission>
                  }
                />
                <Route
                  path="/appointments/new"
                  element={
                    <RequirePermission action="appointments.create">
                      <BookAppointmentPage />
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
                      <ReportsPage />
                    </RequirePermission>
                  }
                />
                <Route
                  path="/sms"
                  element={
                    <RequirePermission action="sms.view_logs">
                      <SmsPage />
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
                      <SettingsPage />
                    </RequirePermission>
                  }
                />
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
