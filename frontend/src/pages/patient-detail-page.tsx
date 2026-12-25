import * as React from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Calendar,
  Info,
  Pencil,
  Plus,
  Printer,
  Shield,
  Stethoscope,
  Trash2,
} from "lucide-react";
import { appointmentsApi, patientsApi, type Appointment, type EmergencyContact } from "@/api";
import { useAuth } from "@/context/auth-context";
import { getPlainErrorMessage } from "@/lib/api-errors";
import { calculateAge, formatDate, formatTime, formatUGX } from "@/lib/formatters";
import { can } from "@/lib/permissions";
import { VISIT_STATUS_LABELS, visitStatusVariant } from "@/lib/visit-utils";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DataTable, type TableColumn } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/components/ui/toast";
import { AppointmentDetailModal } from "@/components/appointments/appointment-detail-modal";
import { AppointmentFormModal } from "@/components/appointments/appointment-form-modal";
import { InsuranceSummaryBadge } from "@/components/billing/insurance-badge";
import { PatientBillingTab } from "@/components/billing/patient-billing-tab";
import { PatientFilesTab } from "@/components/clinical/patient-files-tab";
import { PatientTreatmentPlansTab } from "@/components/clinical/patient-treatment-plans-tab";
import { PatientVisitsTab } from "@/components/clinical/patient-visits-tab";
import { EmergencyContactModal } from "@/components/patients/emergency-contact-modal";
import { PatientFormModal } from "@/components/patients/patient-form-modal";
import { PatientHistoryTab } from "@/components/patients/patient-history-tab";
import { PatientMessagesTab } from "@/components/sms/patient-messages-tab";

function appointmentBadgeVariant(status: string): BadgeProps["variant"] {
  if (status === "completed" || status === "confirmed") return "paid";
  if (status === "checked_in" || status === "in_progress") return "pending";
  if (status === "cancelled" || status === "no_show") return "overdue";
  return "scheduled";
}

function appointmentStatusLabel(status: string): string {
  const labels: Record<string, string> = {
    scheduled: "Scheduled",
    confirmed: "Confirmed",
    checked_in: "Checked in",
    in_progress: "In progress",
    completed: "Completed",
    cancelled: "Cancelled",
    no_show: "No-show",
  };
  return labels[status] ?? status;
}

export function PatientDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const patientId = Number(id);
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [editPatientOpen, setEditPatientOpen] = React.useState(false);
  const [contactModalOpen, setContactModalOpen] = React.useState(false);
  const [editingContact, setEditingContact] = React.useState<EmergencyContact | null>(null);
  const [deletingContact, setDeletingContact] = React.useState<EmergencyContact | null>(null);
  const [bookApptOpen, setBookApptOpen] = React.useState(false);
  const [editingAppt, setEditingAppt] = React.useState<Appointment | null>(null);
  const [selectedAppt, setSelectedAppt] = React.useState<Appointment | null>(null);

  const canEditPatient = can(user?.role, "patients.edit");
  const canViewHistory = can(user?.role, "clinical.history.view");
  const canViewClinicalRecords = can(user?.role, "clinical.records.view");
  const canEditHistory = can(user?.role, "clinical.history.edit");
  const canCreateAppointment = can(user?.role, "appointments.create");
  const canCreateVisit = can(user?.role, "clinical.records.edit");
  const canUploadClinicalFile = can(user?.role, "files.upload_clinical");
  const canUploadDocumentFile = can(user?.role, "files.upload_document");
  const canDeleteFile = can(user?.role, "files.delete");
  const canViewBilling = can(user?.role, "billing.view");
  const canTakePayment = can(user?.role, "billing.take_payment");

  const requestedTab = searchParams.get("tab") ?? "overview";
  const visibleTabs = ["overview", "appointments", "messages"];
  if (canViewBilling) visibleTabs.push("billing");
  if (canViewHistory) visibleTabs.push("medical");
  if (canViewClinicalRecords) visibleTabs.push("plans", "visits", "files");
  const activeTab = visibleTabs.includes(requestedTab) ? requestedTab : "overview";
  const setActiveTab = (tab: string) => {
    const params = new URLSearchParams(searchParams);
    if (tab === "overview") {
      params.delete("tab");
    } else {
      params.set("tab", tab);
    }
    setSearchParams(params, { replace: true });
  };

  const patientQuery = useQuery({
    queryKey: ["patients", patientId],
    queryFn: () => patientsApi.get(patientId),
    enabled: Number.isFinite(patientId) && patientId > 0,
  });

  const patientApptsQuery = useQuery({
    queryKey: ["appointments", "patient", patientId],
    queryFn: () => appointmentsApi.list({ patient_id: patientId, per_page: 50 }),
    enabled: Number.isFinite(patientId) && patientId > 0 && activeTab === "appointments",
  });

  const deleteContactMutation = useMutation({
    mutationFn: (contactId: number) => patientsApi.deleteEmergencyContact(patientId, contactId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["patients", patientId] });
      toast({
        variant: "success",
        title: "Emergency contact removed",
        description: `${deletingContact?.name ?? "Contact"} was removed from the patient record.`,
      });
      setDeletingContact(null);
    },
    onError: (err) => {
      toast({
        variant: "error",
        title: "Could not remove contact",
        description: getPlainErrorMessage(err),
      });
      setDeletingContact(null);
    },
  });

  if (patientQuery.isLoading) {
    return (
      <div className="rounded border border-border bg-surface p-2xl text-center font-body text-body-md text-text-secondary">
        Loading patient record...
      </div>
    );
  }

  if (patientQuery.isError || !patientQuery.data) {
    return (
      <Card>
        <CardContent className="flex flex-col items-start gap-md py-2xl">
          <div className="flex items-center gap-sm text-alert-danger-text">
            <AlertCircle className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
            <h2 className="font-title text-section-title">Could not load patient record</h2>
          </div>
          <p className="font-body text-body-md text-text-secondary">
            {getPlainErrorMessage(patientQuery.error, "Patient record not found.")}
          </p>
          <Button variant="secondary" asChild>
            <Link to="/patients">
              <ArrowLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              <span>Back to patients</span>
            </Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  const patient = patientQuery.data.data;
  const age = calculateAge(patient.date_of_birth, new Date());
  const genderLabel =
    patient.gender === "female" ? "Female" : patient.gender === "male" ? "Male" : "Other";

  const hasClinicalAlert =
    canViewHistory && Boolean(patient.allergies || patient.chronic_conditions);

  return (
    <div className="flex flex-col gap-lg">
      {/* Screen view (hidden when printing registration summary) */}
      <div className="flex flex-col gap-lg print:hidden">
        <div className="flex items-center justify-between gap-md">
          <Link
            to="/patients"
            className="inline-flex items-center gap-xs font-label text-label-sm text-text-secondary hover:text-text-primary hover:underline"
          >
            <ArrowLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            <span>Back to patients</span>
          </Link>

          <Button variant="secondary" size="sm" onClick={() => window.print()}>
            <Printer className="h-4 w-4 text-text-secondary" strokeWidth={1.75} aria-hidden="true" />
            <span>Print registration summary</span>
          </Button>
        </div>

        {/* Golden-screen Patient Header Card matching docs/design/screens/patient_overview/code.html */}
        <section className="flex flex-col gap-lg rounded border border-border bg-surface p-xl pb-0">
          <div className="flex flex-col justify-between gap-md md:flex-row md:items-center">
            <div className="flex flex-col gap-xs">
              <div className="flex flex-wrap items-center gap-md">
                <h2 className="font-title text-page-title text-text-primary">{patient.full_name}</h2>
                <Badge variant="neutral" className="tabular-nums">
                  {patient.patient_number}
                </Badge>
                {patient.insurance_summary ? (
                  <InsuranceSummaryBadge summary={patient.insurance_summary} />
                ) : canViewBilling ? (
                  <Link
                    to={`/patients/${patient.id}?tab=billing&addInsurance=1`}
                    className="inline-flex items-center gap-xs font-label text-label-sm text-primary hover:underline"
                  >
                    <Shield className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                    <span>Add insurance</span>
                  </Link>
                ) : null}
              </div>
              <div className="flex flex-wrap items-center gap-lg font-body text-body-md text-text-secondary">
                <span>
                  Age {age ?? "—"} · {genderLabel}
                </span>
                <span className="tabular-nums">{patient.phone}</span>
                {patient.primary_dentist_name ? (
                  <span>Primary dentist: {patient.primary_dentist_name}</span>
                ) : null}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-sm">
              {canCreateAppointment ? (
                <Button variant="secondary" asChild>
                  <Link
                    to={`/appointments/new?patient_id=${patient.id}`}
                    state={{
                      lockedPatient: {
                        id: patient.id,
                        full_name: patient.full_name,
                        patient_number: patient.patient_number,
                      },
                    }}
                  >
                    <Calendar className="h-4 w-4 text-text-secondary" strokeWidth={1.75} aria-hidden="true" />
                    <span>Book appointment</span>
                  </Link>
                </Button>
              ) : null}
              {canCreateVisit &&
              patient.active_visit &&
              patient.active_visit.status !== "awaiting_consultation_fee" ? (
                <Button variant="primary" asChild>
                  <Link to={`/patients/${patient.id}/visits/${patient.active_visit.id}`}>
                    <Stethoscope className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    <span>Open current visit</span>
                  </Link>
                </Button>
              ) : null}
            </div>
          </div>

          {/* Website-reported insurer hint (Admin, Receptionist, Accountant) */}
          {canViewBilling && patient.reported_online_insurance ? (
            <div className="flex flex-wrap items-center justify-between gap-sm rounded border border-primary-tint-border bg-primary-tint px-md py-sm">
              <div className="flex items-center gap-sm font-body text-body-md text-primary-tint-text">
                <Info className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>
                  Reported online: <strong>{patient.reported_online_insurance.provider_name}</strong>. Add and verify the policy.
                </span>
              </div>
              {can(user?.role, "billing.create_invoice") ? (
                <Button variant="primary" size="sm" asChild>
                  <Link
                    to={`/patients/${patient.id}?tab=billing&addInsurance=1&providerId=${patient.reported_online_insurance.provider_id}`}
                  >
                    <Plus className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                    <span>Add insurance</span>
                  </Link>
                </Button>
              ) : null}
            </div>
          ) : null}

          {/* Red clinical alert strip for allergies & serious conditions (never shown to Accountant) */}
          {hasClinicalAlert ? (
            <div
              role="alert"
              className="flex flex-wrap items-center gap-sm rounded border border-alert-danger-border bg-alert-danger-bg px-lg py-md text-alert-danger-text"
            >
              <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              {patient.allergies ? (
                <span className="font-body text-body-semibold">
                  Allergy: {patient.allergies}
                </span>
              ) : null}
              {patient.allergies && patient.chronic_conditions ? (
                <span aria-hidden="true">·</span>
              ) : null}
              {patient.chronic_conditions ? (
                <span className="font-body text-body-semibold">
                  Condition: {patient.chronic_conditions}
                </span>
              ) : null}
            </div>
          ) : null}

          {/* Patient hub tabs */}
          <Tabs value={activeTab} onValueChange={setActiveTab}>
            <TabsList className="-mx-xl px-xl">
              <TabsTrigger value="overview">Overview</TabsTrigger>
              <TabsTrigger value="appointments">Appointments</TabsTrigger>
              {canViewHistory ? <TabsTrigger value="medical">Medical History</TabsTrigger> : null}
              {canViewClinicalRecords ? <TabsTrigger value="plans">Treatment Plans</TabsTrigger> : null}
              {canViewClinicalRecords ? <TabsTrigger value="visits">Visits</TabsTrigger> : null}
              {canViewClinicalRecords ? <TabsTrigger value="files">Files</TabsTrigger> : null}
              {canViewBilling ? <TabsTrigger value="billing">Billing</TabsTrigger> : null}
              <TabsTrigger value="messages">Messages</TabsTrigger>
            </TabsList>
          </Tabs>
        </section>

        {/* Tab content */}
        {activeTab === "overview" ? (
          <section className="grid grid-cols-1 gap-xl lg:grid-cols-3 items-start">
            {/* Left 2 columns */}
            <div className="flex flex-col gap-xl lg:col-span-2">
              <div className="grid grid-cols-1 gap-xl md:grid-cols-2 items-stretch">
                {/* Personal details card */}
                <Card className="flex h-full flex-col">
                  <CardHeader>
                    <CardTitle>Personal details</CardTitle>
                    {canEditPatient ? (
                      <Button variant="link" onClick={() => setEditPatientOpen(true)}>
                        Edit
                      </Button>
                    ) : null}
                  </CardHeader>
                  <CardContent>
                    <dl className="grid grid-cols-2 gap-x-lg gap-y-md">
                      <div>
                        <dt className="font-caption text-caption text-text-secondary">
                          Date of birth
                        </dt>
                        <dd className="font-body text-body-medium tabular-nums text-text-primary">
                          {formatDate(patient.date_of_birth)}
                        </dd>
                      </div>
                      <div>
                        <dt className="font-caption text-caption text-text-secondary">
                          National ID (NIN)
                        </dt>
                        <dd className="font-body text-body-medium tabular-nums text-text-primary">
                          {patient.national_id || "—"}
                        </dd>
                      </div>
                      <div>
                        <dt className="font-caption text-caption text-text-secondary">Phone</dt>
                        <dd className="font-body text-body-medium tabular-nums text-text-primary">
                          {patient.phone}
                        </dd>
                      </div>
                      <div>
                        <dt className="font-caption text-caption text-text-secondary">Email</dt>
                        <dd className="truncate font-body text-body-medium text-text-primary">
                          {patient.email || "—"}
                        </dd>
                      </div>
                      <div>
                        <dt className="font-caption text-caption text-text-secondary">District</dt>
                        <dd className="font-body text-body-medium text-text-primary">
                          {patient.district || "—"}
                        </dd>
                      </div>
                      <div className="col-span-2">
                        <dt className="font-caption text-caption text-text-secondary">Address</dt>
                        <dd className="font-body text-body-medium text-text-primary">
                          {patient.address || "—"}
                        </dd>
                      </div>
                      {patient.occupation ? (
                        <div className="col-span-2">
                          <dt className="font-caption text-caption text-text-secondary">
                            Occupation
                          </dt>
                          <dd className="font-body text-body-medium text-text-primary">
                            {patient.occupation}
                          </dd>
                        </div>
                      ) : null}
                    </dl>
                  </CardContent>
                </Card>

                {/* Emergency contacts card (hidden from Accountant) */}
                {canViewClinicalRecords ? (
                  <Card className="flex h-full flex-col">
                    <CardHeader>
                      <CardTitle>Emergency contacts</CardTitle>
                      {canEditPatient ? (
                        <Button
                          variant="link"
                          onClick={() => {
                            setEditingContact(null);
                            setContactModalOpen(true);
                          }}
                        >
                          Add
                        </Button>
                      ) : null}
                    </CardHeader>
                    <CardContent className="flex flex-1 flex-col gap-md">
                      {patient.emergency_contacts && patient.emergency_contacts.length > 0 ? (
                        <div className="divide-y divide-border">
                          {patient.emergency_contacts.map((contact) => (
                            <div
                              key={contact.id}
                              className="flex items-start justify-between gap-md py-sm first:pt-0 last:pb-0"
                            >
                              <div className="flex flex-col gap-xs">
                                <span className="font-body text-body-medium text-text-primary">
                                  {contact.name}
                                </span>
                                <span className="font-caption text-caption text-text-secondary">
                                  {contact.relationship} ·{" "}
                                  <span className="tabular-nums">{contact.phone}</span>
                                </span>
                              </div>
                              {canEditPatient ? (
                                <div className="flex items-center gap-xs shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingContact(contact);
                                      setContactModalOpen(true);
                                    }}
                                    className="inline-flex h-8 items-center gap-xs rounded border border-border bg-surface px-sm font-label text-label-sm text-text-secondary hover:bg-surface-subtle hover:text-text-primary"
                                  >
                                    <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                                    <span>Edit</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setDeletingContact(contact)}
                                    className="inline-flex h-8 items-center gap-xs rounded border border-alert-danger-border bg-alert-danger-bg px-sm font-label text-label-sm text-alert-danger-text hover:bg-status-overdue-bg"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                                    <span>Remove</span>
                                  </button>
                                </div>
                              ) : null}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="font-body text-body-md text-text-secondary">
                          No emergency contact recorded yet.
                        </p>
                      )}
                    </CardContent>
                  </Card>
                ) : (
                  <Card className="flex h-full flex-col">
                    <CardHeader>
                      <CardTitle>Accountant access notice</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <p className="font-body text-body-md text-text-secondary">
                        Clinical records, allergies, medical history, and visit notes are restricted
                        to clinical staff. Use the Billing tab for invoices and payments.
                      </p>
                    </CardContent>
                  </Card>
                )}
              </div>

              {/* Recent visits list (hidden from Accountant) */}
              {canViewClinicalRecords ? (
                <Card>
                  <CardHeader>
                    <CardTitle>Recent visits</CardTitle>
                    <Button variant="link" onClick={() => setActiveTab("visits")}>
                      View all visits
                    </Button>
                  </CardHeader>
                  <CardContent>
                    {patient.recent_visits && patient.recent_visits.length > 0 ? (
                      <div className="divide-y divide-border">
                        {patient.recent_visits.map((visit) => (
                          <div
                            key={visit.id}
                            className="flex flex-col justify-between gap-sm py-md first:pt-0 last:pb-0 sm:flex-row sm:items-center"
                          >
                            <div className="flex flex-col gap-xs">
                              <span className="font-body text-body-medium text-text-primary">
                                {visit.chief_complaint}
                              </span>
                              <span className="font-caption text-caption text-text-secondary">
                                {formatDate(visit.visited_at)} · {visit.dentist_name}
                              </span>
                            </div>
                            <Badge
                              variant={visitStatusVariant(visit.status)}
                              className="self-start sm:self-center"
                            >
                              {VISIT_STATUS_LABELS[visit.status]}
                            </Badge>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="font-body text-body-md text-text-secondary">
                        No visits recorded for this patient yet.
                      </p>
                    )}
                  </CardContent>
                </Card>
              ) : null}
            </div>

            {/* Right column: Outstanding balance + Upcoming appointments */}
            <div className="flex flex-col gap-xl lg:col-span-1">
              {canViewBilling ? (
                <Card>
                  <CardHeader>
                    <CardTitle>Outstanding balance</CardTitle>
                    <Badge variant={(patient.outstanding_balance ?? 0) > 0 ? "pending" : "paid"}>
                      {(patient.outstanding_balance ?? 0) > 0 ? "Balance due" : "Clear"}
                    </Badge>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-lg">
                    <div className="flex flex-col gap-xs">
                      <span className="font-metric text-metric-value tabular-nums text-text-primary">
                        {formatUGX(patient.outstanding_balance ?? 0)}
                      </span>
                      {patient.latest_invoice ? (
                        <span className="font-caption text-caption text-text-secondary">
                          Invoice {patient.latest_invoice.invoice_number} · Due{" "}
                          {formatDate(patient.latest_invoice.due_date)}
                        </span>
                      ) : (
                        <span className="font-caption text-caption text-text-secondary">
                          No open invoices
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-sm">
                      {canTakePayment && (patient.outstanding_balance ?? 0) > 0 ? (
                        <Button variant="primary" className="flex-1" asChild>
                          <Link to="/billing">Record payment</Link>
                        </Button>
                      ) : null}
                      <Button variant="secondary" onClick={() => setActiveTab("billing")}>
                        View billing
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ) : null}

              <Card>
                <CardHeader>
                  <CardTitle>Upcoming appointments</CardTitle>
                </CardHeader>
                <CardContent>
                  {patient.upcoming_appointments.length > 0 ? (
                    <div className="divide-y divide-border">
                      {patient.upcoming_appointments.map((appt) => (
                        <div
                          key={appt.id}
                          className="flex flex-col gap-xs py-md first:pt-0 last:pb-0"
                        >
                          <div className="flex items-center justify-between gap-sm">
                            <span className="font-body text-body-medium tabular-nums text-text-primary">
                              {formatDate(appt.starts_at)} · {formatTime(appt.starts_at)}
                            </span>
                            <Badge variant={appointmentBadgeVariant(appt.status)}>
                              {appointmentStatusLabel(appt.status)}
                            </Badge>
                          </div>
                          <span className="font-body text-body-md text-text-primary">
                            {appt.reason}
                          </span>
                          <span className="font-caption text-caption text-text-secondary">
                            {appt.dentist_name}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="font-body text-body-md text-text-secondary">
                      No upcoming appointments scheduled.
                    </p>
                  )}
                </CardContent>
              </Card>
            </div>
          </section>
        ) : null}

        {activeTab === "appointments" ? (
          <div className="flex flex-col gap-md">
            <div className="flex items-center justify-between gap-md">
              <h3 className="font-title text-section-title text-text-primary">
                Patient appointments
              </h3>
              {canCreateAppointment ? (
                <Button variant="primary" asChild>
                  <Link
                    to={`/appointments/new?patient_id=${patient.id}`}
                    state={{
                      lockedPatient: {
                        id: patient.id,
                        full_name: patient.full_name,
                        patient_number: patient.patient_number,
                      },
                    }}
                  >
                    <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    <span>Book appointment</span>
                  </Link>
                </Button>
              ) : null}
            </div>
            <DataTable<Appointment>
              columns={
                [
                  {
                    key: "date",
                    header: "Date & Time",
                    className: "whitespace-nowrap",
                    render: (row) => (
                      <span className="font-body text-body-medium tabular-nums text-text-primary">
                        {formatDate(row.starts_at)} · {formatTime(row.starts_at)}
                      </span>
                    ),
                  },
                  {
                    key: "dentist",
                    header: "Dentist",
                    className: "whitespace-nowrap",
                    render: (row) => (
                      <span className="font-body text-body-md text-text-secondary">
                        {row.dentist_name}
                      </span>
                    ),
                  },
                  {
                    key: "reason",
                    header: "Reason",
                    render: (row) => (
                      <span className="font-body text-body-md text-text-primary">{row.reason}</span>
                    ),
                  },
                  {
                    key: "status",
                    header: "Status",
                    className: "whitespace-nowrap",
                    render: (row) => (
                      <Badge variant={appointmentBadgeVariant(row.status)}>
                        {appointmentStatusLabel(row.status)}
                      </Badge>
                    ),
                  },
                  {
                    key: "action",
                    header: "Action",
                    align: "right",
                    className: "whitespace-nowrap",
                    render: (row) => (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setSelectedAppt(row)}
                      >
                        Details
                      </Button>
                    ),
                  },
                ] satisfies TableColumn<Appointment>[]
              }
              data={patientApptsQuery.data?.data ?? []}
              rowKey={(r) => r.id}
              dense
              emptyTitle="No appointments yet"
              emptyDescription="Book an appointment for this patient to schedule their next visit."
            />
          </div>
        ) : null}

        {activeTab === "medical" && canViewHistory ? (
          <PatientHistoryTab
            patientId={patient.id}
            medicalHistory={patient.medical_history}
            dentalHistory={patient.dental_history}
            canEdit={canEditHistory}
            onUpdated={() => queryClient.invalidateQueries({ queryKey: ["patients", patientId] })}
          />
        ) : null}

        {activeTab === "plans" && canViewClinicalRecords ? (
          <PatientTreatmentPlansTab patientId={patient.id} canEdit={canCreateVisit} canViewBilling={canViewBilling} />
        ) : null}

        {activeTab === "visits" && canViewClinicalRecords ? (
          <PatientVisitsTab
            patientId={patient.id}
            canEdit={canCreateVisit}
          />
        ) : null}

        {activeTab === "files" && canViewClinicalRecords ? (
          <PatientFilesTab
            patientId={patient.id}
            canUploadClinical={canUploadClinicalFile}
            canUploadDocument={canUploadDocumentFile}
            canDelete={canDeleteFile}
          />
        ) : null}

        {activeTab === "billing" && canViewBilling ? (
          <PatientBillingTab
            patient={{
              id: patient.id,
              full_name: patient.full_name,
              patient_number: patient.patient_number,
            }}
            canCreateInvoice={can(user?.role, "billing.create_invoice")}
            reportedOnlineInsurance={patient.reported_online_insurance}
          />
        ) : null}

        {activeTab === "messages" ? (
          <PatientMessagesTab
            patient={{
              id: patient.id,
              full_name: patient.full_name,
              phone: patient.phone,
              sms_opt_out: patient.sms_opt_out,
            }}
            canSend={can(user?.role, "sms.send")}
          />
        ) : null}
      </div>

      {/* Printable A4 Patient Registration Summary (visible only when printing) */}
      <section className="hidden print:block bg-surface text-text-primary">
        <div className="mb-lg flex items-start justify-between border-b border-border pb-md">
          <div>
            <h1 className="font-title text-page-title">Trust Dental Clinic</h1>
            <p className="font-body text-body-md text-text-secondary">
              Mbarara, Uganda · +256 772 200 100
            </p>
          </div>
          <div className="text-right">
            <p className="font-body text-body-semibold">Patient Registration Summary</p>
            <p className="font-caption text-caption tabular-nums text-text-secondary">
              {patient.patient_number} · Printed {formatDate(new Date())}
            </p>
          </div>
        </div>

        <div className="mb-lg grid grid-cols-2 gap-md border-b border-border pb-md">
          <div>
            <p className="font-caption text-caption text-text-secondary">Full name</p>
            <p className="font-body text-body-semibold">{patient.full_name}</p>
          </div>
          <div>
            <p className="font-caption text-caption text-text-secondary">Patient number</p>
            <p className="font-body text-body-semibold tabular-nums">{patient.patient_number}</p>
          </div>
          <div>
            <p className="font-caption text-caption text-text-secondary">Date of birth &amp; Gender</p>
            <p className="font-body text-body-md tabular-nums">
              {formatDate(patient.date_of_birth)} ({age ?? "—"} yrs) · {genderLabel}
            </p>
          </div>
          <div>
            <p className="font-caption text-caption text-text-secondary">Phone</p>
            <p className="font-body text-body-md tabular-nums">{patient.phone}</p>
          </div>
          <div>
            <p className="font-caption text-caption text-text-secondary">National ID (NIN)</p>
            <p className="font-body text-body-md tabular-nums">{patient.national_id || "—"}</p>
          </div>
          <div>
            <p className="font-caption text-caption text-text-secondary">Email</p>
            <p className="font-body text-body-md">{patient.email || "—"}</p>
          </div>
          <div>
            <p className="font-caption text-caption text-text-secondary">District</p>
            <p className="font-body text-body-md">{patient.district || "—"}</p>
          </div>
          <div className="col-span-2">
            <p className="font-caption text-caption text-text-secondary">Address</p>
            <p className="font-body text-body-md">{patient.address || "—"}</p>
          </div>
        </div>

        {canViewClinicalRecords ? (
          <div className="mb-lg border-b border-border pb-md">
            <h2 className="mb-sm font-title text-card-title">Emergency contacts</h2>
            {patient.emergency_contacts && patient.emergency_contacts.length > 0 ? (
              <ul className="flex flex-col gap-xs">
                {patient.emergency_contacts.map((c) => (
                  <li key={c.id} className="font-body text-body-md">
                    {c.name} ({c.relationship}) — <span className="tabular-nums">{c.phone}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="font-body text-body-md text-text-secondary">None recorded.</p>
            )}
          </div>
        ) : null}

        {canViewHistory ? (
          <div className="mb-lg">
            <h2 className="mb-sm font-title text-card-title">Medical &amp; Allergy Summary</h2>
            <p className="font-body text-body-md">
              <strong>Allergies:</strong> {patient.medical_history?.allergies || "None reported"}
            </p>
            <p className="font-body text-body-md">
              <strong>Chronic conditions:</strong>{" "}
              {patient.medical_history?.chronic_conditions || "None reported"}
            </p>
            <p className="font-body text-body-md">
              <strong>Current medications:</strong>{" "}
              {patient.medical_history?.current_medications || "None reported"}
            </p>
          </div>
        ) : null}
      </section>

      {/* Modals */}
      <PatientFormModal
        open={editPatientOpen}
        onOpenChange={setEditPatientOpen}
        patient={patient}
        onSaved={() => {
          queryClient.invalidateQueries({ queryKey: ["patients", patientId] });
          queryClient.invalidateQueries({ queryKey: ["patients"] });
        }}
      />

      <EmergencyContactModal
        open={contactModalOpen}
        onOpenChange={setContactModalOpen}
        patientId={patient.id}
        contact={editingContact}
        onSaved={() => queryClient.invalidateQueries({ queryKey: ["patients", patientId] })}
      />

      <ConfirmDialog
        open={Boolean(deletingContact)}
        onOpenChange={(open) => !open && setDeletingContact(null)}
        title={`Remove ${deletingContact?.name ?? "emergency contact"}?`}
        description={`Remove ${deletingContact?.name ?? "this contact"} (${deletingContact?.relationship ?? ""}) from ${patient.full_name}'s emergency contacts?`}
        confirmLabel="Remove contact"
        destructive
        isLoading={deleteContactMutation.isPending}
        onConfirm={() => {
          if (deletingContact) deleteContactMutation.mutate(deletingContact.id);
        }}
      />

      <AppointmentFormModal
        open={bookApptOpen}
        onOpenChange={(open) => {
          setBookApptOpen(open);
          if (!open) setEditingAppt(null);
        }}
        appointment={editingAppt}
        lockedPatient={{
          id: patient.id,
          full_name: patient.full_name,
          patient_number: patient.patient_number,
        }}
      />

      <AppointmentDetailModal
        appointment={selectedAppt}
        onClose={() => setSelectedAppt(null)}
        onReschedule={(appt) => {
          setEditingAppt(appt);
          setBookApptOpen(true);
        }}
      />
    </div>
  );
}

function unusedPlaceholderCleanup() {
  return null;
}
void unusedPlaceholderCleanup;
