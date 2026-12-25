import * as React from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Info, Pencil, Plus, Shield, ShieldOff, XCircle } from "lucide-react";
import {
  billingApi,
  type Invoice,
  type PatientInsurance,
  type ReportedOnlineInsurance,
} from "@/api";
import { formatDate, formatDateTime, formatUGX } from "@/lib/formatters";
import { getPlainErrorMessage } from "@/lib/api-errors";
import { insuranceKeys } from "@/lib/insurance-keys";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DataTable, type TableColumn } from "@/components/ui/table";
import { useToast } from "@/components/ui/toast";
import { CreateInvoiceModal } from "@/components/billing/create-invoice-modal";
import {
  DeactivateInsuranceModal,
  PatientInsuranceFormModal,
  VerifyInsuranceModal,
} from "@/components/billing/patient-insurance-modals";
import { invoiceBadgeVariant, invoiceStatusLabel } from "@/pages/invoice-detail-page";

export interface PatientBillingTabProps {
  patient: { id: number; full_name: string; patient_number: string };
  canCreateInvoice: boolean;
  reportedOnlineInsurance?: ReportedOnlineInsurance | null;
}

const RELATIONSHIP_LABELS: Record<string, string> = {
  self: "Self",
  spouse: "Spouse",
  child: "Child",
  parent: "Parent",
  other: "Other",
};

export function PatientBillingTab({
  patient,
  canCreateInvoice,
  reportedOnlineInsurance,
}: PatientBillingTabProps) {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [createInvOpen, setCreateInvOpen] = React.useState(false);
  const [policyModalOpen, setPolicyModalOpen] = React.useState(false);
  const [editingPolicy, setEditingPolicy] = React.useState<PatientInsurance | null>(null);
  const [prefillProviderId, setPrefillProviderId] = React.useState<number | null>(null);
  const [verifyTarget, setVerifyTarget] = React.useState<{
    mode: "verify" | "reject";
    policy: PatientInsurance;
  } | null>(null);
  const [deactivatingPolicy, setDeactivatingPolicy] = React.useState<PatientInsurance | null>(null);

  // Support deep link ?tab=billing&addInsurance=1&providerId=<id> from Patient header / online hint
  React.useEffect(() => {
    if (!canCreateInvoice) return;
    if (searchParams.get("addInsurance") === "1") {
      const pid = searchParams.get("providerId");
      setEditingPolicy(null);
      setPrefillProviderId(pid ? Number(pid) : null);
      setPolicyModalOpen(true);
      const next = new URLSearchParams(searchParams);
      next.delete("addInsurance");
      next.delete("providerId");
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams, canCreateInvoice]);

  const invoicesQuery = useQuery({
    queryKey: ["invoices", "patient", patient.id],
    queryFn: () => billingApi.listInvoices({ patient_id: patient.id, per_page: 50 }),
  });

  const insurancesQuery = useQuery({
    queryKey: insuranceKeys.patientPolicies(patient.id),
    queryFn: () => billingApi.listPatientInsurances(patient.id),
  });

  const reactivateMutation = useMutation({
    mutationFn: (policy: PatientInsurance) =>
      billingApi.updatePatientInsurance(patient.id, policy.id, { is_active: true }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: insuranceKeys.patientPolicies(patient.id) });
      queryClient.invalidateQueries({ queryKey: ["patients"] });
      queryClient.invalidateQueries({ queryKey: ["visits"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      toast({ variant: "success", title: "Insurance policy reactivated" });
    },
    onError: (err) => {
      toast({
        variant: "error",
        title: "Could not reactivate policy",
        description: getPlainErrorMessage(err),
      });
    },
  });

  const columns: TableColumn<Invoice>[] = [
    {
      key: "invoice_number",
      header: "Invoice No.",
      render: (row) => (
        <Link
          to={`/billing/invoices/${row.id}`}
          className="font-body text-body-medium tabular-nums text-primary hover:underline"
        >
          {row.invoice_number}
        </Link>
      ),
    },
    {
      key: "issued_at",
      header: "Issued",
      render: (row) => (
        <span className="font-body text-body-md tabular-nums text-text-secondary">
          {formatDate(row.issued_at)}
        </span>
      ),
    },
    {
      key: "total",
      header: "Patient total",
      align: "right",
      render: (row) => (
        <span className="font-body text-body-md tabular-nums text-text-primary">
          {formatUGX(row.total)}
        </span>
      ),
    },
    {
      key: "balance",
      header: "Balance due",
      align: "right",
      render: (row) => (
        <span
          className={
            row.balance > 0
              ? "font-body text-body-medium tabular-nums text-status-overdue-text"
              : "font-body text-body-md tabular-nums text-text-secondary"
          }
        >
          {formatUGX(row.balance)}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (row) => (
        <Badge variant={invoiceBadgeVariant(row.status)}>
          {invoiceStatusLabel(row.status)}
        </Badge>
      ),
    },
    {
      key: "action",
      header: "Action",
      align: "right",
      render: (row) => (
        <Button variant="secondary" size="sm" asChild>
          <Link to={`/billing/invoices/${row.id}`}>View</Link>
        </Button>
      ),
    },
  ];

  const insurances = insurancesQuery.data?.data ?? [];

  const openAddPolicy = (providerId: number | null = null) => {
    setEditingPolicy(null);
    setPrefillProviderId(providerId);
    setPolicyModalOpen(true);
  };

  return (
    <div className="flex flex-col gap-xl">
      {/* Patient insurance policies */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-sm">
            <Shield className="h-4 w-4 text-text-secondary" strokeWidth={1.75} aria-hidden="true" />
            <CardTitle>Insurance coverage</CardTitle>
          </div>
          {canCreateInvoice ? (
            <Button variant="secondary" size="sm" onClick={() => openAddPolicy(null)}>
              <Plus className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>Add insurance</span>
            </Button>
          ) : null}
        </CardHeader>
        <CardContent className="flex flex-col gap-md">
          {reportedOnlineInsurance ? (
            <div className="flex flex-wrap items-center justify-between gap-sm rounded border border-primary-tint-border bg-primary-tint px-md py-sm">
              <div className="flex items-center gap-sm font-body text-body-md text-primary-tint-text">
                <Info className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>
                  Reported online: <strong>{reportedOnlineInsurance.provider_name}</strong> ({reportedOnlineInsurance.booking_reference}). Add and verify the policy.
                </span>
              </div>
              {canCreateInvoice ? (
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => openAddPolicy(reportedOnlineInsurance.provider_id)}
                >
                  <Plus className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  <span>Add {reportedOnlineInsurance.provider_name}</span>
                </Button>
              ) : null}
            </div>
          ) : null}

          {insurances.length === 0 ? (
            <p className="font-body text-body-md text-text-secondary">
              No insurance policy recorded (self-pay patient).
            </p>
          ) : (
            <div className="divide-y divide-border">
              {insurances.map((ins) => {
                const reason = ins.eligibility?.reason ?? null;
                const memberMissing = Boolean(ins.member_number_missing) || !ins.member_number.trim();
                const providerInactive = ins.provider_is_active === false || reason === "inactive_provider";
                const isExpired = reason === "expired";
                const notYetValid = reason === "not_yet_valid";
                const verStatus = ins.verification_status ?? "unverified";
                const canVerifyThis =
                  canCreateInvoice && ins.is_active && !providerInactive && !memberMissing;

                return (
                  <div
                    key={ins.id}
                    className="flex flex-col justify-between gap-md py-md first:pt-0 last:pb-0 md:flex-row md:items-start"
                  >
                    <div className="flex flex-col gap-xs">
                      <div className="flex flex-wrap items-center gap-xs">
                        <span className="font-body text-body-semibold text-text-primary">
                          {ins.provider_name}
                        </span>
                        <Badge variant={ins.is_active ? "paid" : "neutral"}>
                          {ins.is_active ? "Active" : "Inactive"}
                        </Badge>
                        {providerInactive ? (
                          <Badge variant="neutral">Insurer inactive</Badge>
                        ) : null}
                        {memberMissing ? (
                          <Badge variant="overdue">Member number missing</Badge>
                        ) : null}
                        {verStatus === "verified" ? (
                          <Badge variant="paid">Verified</Badge>
                        ) : verStatus === "rejected" ? (
                          <Badge variant="overdue">Rejected</Badge>
                        ) : (
                          <Badge variant="pending">Unverified</Badge>
                        )}
                        {isExpired ? <Badge variant="overdue">Expired</Badge> : null}
                        {notYetValid ? <Badge variant="pending">Not yet valid</Badge> : null}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-md gap-y-xs font-caption text-caption text-text-secondary">
                        <span>
                          Member No.:{" "}
                          <span className="tabular-nums text-text-primary">
                            {ins.member_number.trim() ? ins.member_number : "Missing"}
                          </span>
                        </span>
                        {ins.policy_number ? (
                          <span>
                            Policy No.:{" "}
                            <span className="tabular-nums text-text-primary">{ins.policy_number}</span>
                          </span>
                        ) : null}
                        {ins.scheme_name ? <span>Scheme: {ins.scheme_name}</span> : null}
                        {ins.relationship_to_principal && ins.relationship_to_principal !== "self" ? (
                          <span>
                            Relationship: {RELATIONSHIP_LABELS[ins.relationship_to_principal] ?? ins.relationship_to_principal}
                            {ins.principal_name ? ` (Principal: ${ins.principal_name})` : ""}
                            {ins.employer_name ? ` · ${ins.employer_name}` : ""}
                          </span>
                        ) : null}
                        {ins.valid_from || ins.valid_to ? (
                          <span className="tabular-nums">
                            Validity: {ins.valid_from ? formatDate(ins.valid_from) : "Open"} –{" "}
                            {ins.valid_to ? formatDate(ins.valid_to) : "Open"}
                          </span>
                        ) : null}
                        {ins.copay_percent_override !== null && ins.copay_percent_override !== undefined ? (
                          <span className="tabular-nums">
                            Co-pay override: {ins.copay_percent_override}%
                          </span>
                        ) : null}
                      </div>

                      {ins.coverage_notes ? (
                        <p className="font-caption text-caption text-text-secondary">
                          Notes: {ins.coverage_notes}
                        </p>
                      ) : null}

                      {ins.verification_note ? (
                        <p className="font-caption text-caption text-text-secondary">
                          {verStatus === "verified" ? "Verified" : "Verification note"}:{" "}
                          {ins.verification_note}
                          {ins.verified_by_name ? ` — ${ins.verified_by_name}` : ""}
                          {ins.verified_at ? ` (${formatDateTime(ins.verified_at)})` : ""}
                        </p>
                      ) : null}
                    </div>

                    {canCreateInvoice ? (
                      <div className="flex flex-wrap items-center gap-xs shrink-0">
                        {canVerifyThis && verStatus !== "verified" ? (
                          <Button
                            type="button"
                            variant="primary"
                            size="sm"
                            onClick={() => setVerifyTarget({ mode: "verify", policy: ins })}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                            <span>Verify</span>
                          </Button>
                        ) : null}
                        {ins.is_active && verStatus !== "rejected" ? (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => setVerifyTarget({ mode: "reject", policy: ins })}
                          >
                            <XCircle className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                            <span>Reject</span>
                          </Button>
                        ) : null}
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            setEditingPolicy(ins);
                            setPrefillProviderId(null);
                            setPolicyModalOpen(true);
                          }}
                        >
                          <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                          <span>Edit</span>
                        </Button>
                        {ins.is_active ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setDeactivatingPolicy(ins)}
                          >
                            <ShieldOff className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                            <span>Deactivate</span>
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            disabled={reactivateMutation.isPending}
                            onClick={() => reactivateMutation.mutate(ins)}
                          >
                            <span>Activate</span>
                          </Button>
                        )}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Invoices list */}
      <div className="flex flex-col gap-md">
        <div className="flex items-center justify-between">
          <h3 className="font-title text-section-title text-text-primary">Patient invoices</h3>
          {canCreateInvoice ? (
            <Button variant="primary" onClick={() => setCreateInvOpen(true)}>
              <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              <span>Create invoice</span>
            </Button>
          ) : null}
        </div>
        <DataTable
          columns={columns}
          data={invoicesQuery.data?.data ?? []}
          rowKey={(r) => r.id}
          dense
          emptyTitle="No invoices for this patient"
          emptyDescription="Create an invoice from completed treatment plan items or clinic services."
        />
      </div>

      <CreateInvoiceModal
        open={createInvOpen}
        onOpenChange={setCreateInvOpen}
        lockedPatient={patient}
        onCreated={(inv) => navigate(`/billing/invoices/${inv.id}`)}
      />

      <PatientInsuranceFormModal
        open={policyModalOpen}
        onOpenChange={(open) => {
          setPolicyModalOpen(open);
          if (!open) {
            setEditingPolicy(null);
            setPrefillProviderId(null);
          }
        }}
        patient={patient}
        editing={editingPolicy}
        initialProviderId={prefillProviderId}
      />

      <VerifyInsuranceModal
        open={Boolean(verifyTarget)}
        onOpenChange={(open) => !open && setVerifyTarget(null)}
        mode={verifyTarget?.mode ?? "verify"}
        patientId={patient.id}
        policy={verifyTarget?.policy ?? null}
      />

      <DeactivateInsuranceModal
        open={Boolean(deactivatingPolicy)}
        onOpenChange={(open) => !open && setDeactivatingPolicy(null)}
        patientId={patient.id}
        policy={deactivatingPolicy}
      />
    </div>
  );
}
