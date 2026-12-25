import * as React from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  Lock,
  Pill,
  Printer,
  Receipt,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import {
  clinicalApi,
  type CoveragePreviewResult,
  type Invoice,
  type VisitBillMedicineItem,
} from "@/api";
import { InsuranceVisitFormCard } from "@/components/billing/insurance-visit-form-card";
import { RecordPaymentModal } from "@/components/billing/record-payment-modal";
import { useAuth } from "@/context/auth-context";
import { getPlainErrorMessage } from "@/lib/api-errors";
import { requiresDiscountApproval } from "@/lib/billing-math";
import { formatDate, formatDateTime, formatUGX } from "@/lib/formatters";
import { VISIT_STATUS_LABELS, visitStatusVariant } from "@/lib/visit-utils";
import { invoiceBadgeVariant, invoiceStatusLabel } from "@/pages/invoice-detail-page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DatePicker } from "@/components/ui/date-picker";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Modal, ModalContent, ModalFooter } from "@/components/ui/modal";
import { MoneyInput } from "@/components/ui/money-input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? "/api/v1";

export function VisitBillingPage() {
  const { visitId: visitIdParam } = useParams<{ visitId: string }>();
  const visitId = Number(visitIdParam);
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const isAdmin = user?.role === "admin";
  const isReceptionist = user?.role === "receptionist";
  const canAccess = isAdmin || isReceptionist;

  const billQuery = useQuery({
    queryKey: ["visits", "bill", visitId],
    queryFn: () => clinicalApi.getVisitBill(visitId),
    enabled: canAccess && Number.isFinite(visitId) && visitId > 0,
  });

  // Adjustments & Insurance form state (preview mode)
  const [discountAmount, setDiscountAmount] = React.useState(0);
  const [discountReason, setDiscountReason] = React.useState("");
  const [applyInsurance, setApplyInsurance] = React.useState(false);
  const [selectedPolicyId, setSelectedPolicyId] = React.useState<number | null>(null);
  const [cardSeenChecked, setCardSeenChecked] = React.useState(false);
  const [selfPayReason, setSelfPayReason] = React.useState("");
  const [insuranceInitialized, setInsuranceInitialized] = React.useState(false);

  // Admin-only manual insurer share adjustment
  const [manualAdjustOpen, setManualAdjustOpen] = React.useState(false);
  const [manualInsuranceAmount, setManualInsuranceAmount] = React.useState(0);
  const [manualInsuranceProviderName, setManualInsuranceProviderName] = React.useState("");
  const [manualReason, setManualReason] = React.useState("");

  const [dueDate, setDueDate] = React.useState("");
  const [dueDateInitialized, setDueDateInitialized] = React.useState(false);
  const [noChargeNote, setNoChargeNote] = React.useState("");
  const [formError, setFormError] = React.useState<string | null>(null);

  // Payment modal state
  const [paymentModalOpen, setPaymentModalOpen] = React.useState(false);
  const [openPaymentAfterIssue, setOpenPaymentAfterIssue] = React.useState(false);
  const [issuedInvoiceForPay, setIssuedInvoiceForPay] = React.useState<Invoice | null>(null);

  // Reason dialogs
  const [returnOpen, setReturnOpen] = React.useState(false);
  const [returnReason, setReturnReason] = React.useState("");

  const [notCollectedItem, setNotCollectedItem] = React.useState<VisitBillMedicineItem | null>(null);
  const [notCollectedReason, setNotCollectedReason] = React.useState("");

  const [releaseEarlyOpen, setReleaseEarlyOpen] = React.useState(false);
  const [releaseEarlyReason, setReleaseEarlyReason] = React.useState("");

  const [closeBalanceOpen, setCloseBalanceOpen] = React.useState(false);
  const [closeBalanceReason, setCloseBalanceReason] = React.useState("");

  const bill = billQuery.data?.data;

  React.useEffect(() => {
    if (bill && !dueDateInitialized) {
      setDueDate(bill.default_due_date);
      setDueDateInitialized(true);
    }
  }, [bill, dueDateInitialized]);

  const eligiblePolicies = React.useMemo(
    () =>
      bill?.eligible_policies ??
      (bill?.patient_insurances ?? []).filter((p) => p.eligibility?.eligible),
    [bill]
  );

  React.useEffect(() => {
    if (!bill || insuranceInitialized) return;
    const defaultPolicyId =
      bill.selected_policy_id ??
      (eligiblePolicies.length === 1 ? eligiblePolicies[0].id : null);
    setSelectedPolicyId(defaultPolicyId);
    setApplyInsurance(defaultPolicyId !== null);
    setCardSeenChecked(Boolean(bill.card_already_seen && defaultPolicyId === bill.visit.patient_insurance_id));
    setInsuranceInitialized(true);
  }, [bill, eligiblePolicies, insuranceInitialized]);

  // Backend coverage preview (single source of truth; never duplicate coverage math in frontend)
  const effectivePreviewPolicyId =
    !manualAdjustOpen && applyInsurance && selectedPolicyId ? selectedPolicyId : null;

  const coveragePreviewQuery = useQuery({
    queryKey: [
      "visits",
      "bill-coverage-preview",
      visitId,
      effectivePreviewPolicyId,
      discountAmount,
    ],
    queryFn: () =>
      clinicalApi.previewVisitBillCoverage(visitId, {
        patient_insurance_id: effectivePreviewPolicyId,
        discount_amount: discountAmount,
      }),
    enabled:
      canAccess &&
      bill?.mode === "preview" &&
      (bill?.preview_lines.length ?? 0) > 0 &&
      !manualAdjustOpen,
    retry: false,
  });

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ["visits", "bill", visitId] });
    queryClient.invalidateQueries({ queryKey: ["visits", "insurance-form", visitId] });
    queryClient.invalidateQueries({ queryKey: ["visits"] });
    queryClient.invalidateQueries({ queryKey: ["insurance-forms"] });
    queryClient.invalidateQueries({ queryKey: ["invoices"] });
    queryClient.invalidateQueries({ queryKey: ["patients"] });
    queryClient.invalidateQueries({ queryKey: ["appointments"] });
  };

  const issueMutation = useMutation({
    mutationFn: () => {
      if (manualAdjustOpen && isAdmin) {
        const matchedPolicy = (bill?.patient_insurances ?? []).find(
          (i) => i.provider_name === manualInsuranceProviderName.trim()
        );
        return clinicalApi.issueVisitBill(visitId, {
          discount_amount: discountAmount,
          discount_reason: discountAmount > 0 ? discountReason.trim() : null,
          insurance_mode: "manual",
          manual_reason: manualReason.trim(),
          insurance_amount: manualInsuranceAmount,
          insurance_provider_name: manualInsuranceAmount > 0 ? manualInsuranceProviderName.trim() : null,
          insurance_provider_id: matchedPolicy ? matchedPolicy.provider_id : null,
          patient_insurance_id: matchedPolicy ? matchedPolicy.id : null,
          due_date: dueDate || null,
          no_charge_note: noChargeNote.trim() || null,
        });
      }

      const applying = Boolean(applyInsurance && selectedPolicyId);
      return clinicalApi.issueVisitBill(visitId, {
        discount_amount: discountAmount,
        discount_reason: discountAmount > 0 ? discountReason.trim() : null,
        apply_insurance: applying,
        patient_insurance_id: applying ? selectedPolicyId : null,
        card_seen: applying ? cardSeenChecked : false,
        self_pay_reason:
          !applying && eligiblePolicies.length > 0 ? selfPayReason.trim() : null,
        due_date: dueDate || null,
        no_charge_note: noChargeNote.trim() || null,
      });
    },
    onSuccess: (res) => {
      setFormError(null);
      invalidateAll();
      const inv = res.data.invoice;
      if (openPaymentAfterIssue && inv && inv.balance > 0) {
        setIssuedInvoiceForPay(inv);
        setPaymentModalOpen(true);
      }
      setOpenPaymentAfterIssue(false);
      toast({
        variant: "success",
        title: inv ? `Bill ${inv.invoice_number} issued` : "Visit billing completed (no charge)",
        description:
          inv && inv.balance > 0
            ? `Balance due: ${formatUGX(inv.balance)}.`
            : `Visit moved to ${VISIT_STATUS_LABELS[res.data.visit.status]}.`,
      });
    },
    onError: (err) => {
      setOpenPaymentAfterIssue(false);
      setFormError(getPlainErrorMessage(err));
    },
  });

  const returnMutation = useMutation({
    mutationFn: () => clinicalApi.returnVisitToDoctor(visitId, returnReason.trim()),
    onSuccess: () => {
      invalidateAll();
      setReturnOpen(false);
      setReturnReason("");
      toast({
        variant: "info",
        title: "Visit returned to doctor",
        description: "The assigned dentist can now edit clinical notes, services, and medicines.",
      });
      navigate("/appointments?view=queue");
    },
    onError: (err) => setFormError(getPlainErrorMessage(err)),
  });

  const handOverMutation = useMutation({
    mutationFn: (payload: { item_ids?: number[]; all?: boolean }) =>
      clinicalApi.handOverVisitMedicines(visitId, payload),
    onSuccess: (res) => {
      setFormError(null);
      invalidateAll();
      toast({
        variant: "success",
        title:
          res.data.visit.status === "completed"
            ? "Medicine handed over — visit completed"
            : "Medicine handed over",
      });
    },
    onError: (err) => setFormError(getPlainErrorMessage(err)),
  });

  const notCollectedMutation = useMutation({
    mutationFn: () =>
      clinicalApi.markMedicineNotCollected(notCollectedItem!.id, notCollectedReason.trim()),
    onSuccess: (res) => {
      setFormError(null);
      invalidateAll();
      setNotCollectedItem(null);
      setNotCollectedReason("");
      toast({
        variant: "info",
        title:
          res.data.visit.status === "completed"
            ? "Marked not collected — visit completed"
            : "Marked as not collected",
        description: "No automatic refund was created. An Admin can reverse payment if needed.",
      });
    },
    onError: (err) => {
      setNotCollectedItem(null);
      setFormError(getPlainErrorMessage(err));
    },
  });

  const releaseEarlyMutation = useMutation({
    mutationFn: () => clinicalApi.releaseVisitMedicinesEarly(visitId, releaseEarlyReason.trim()),
    onSuccess: () => {
      setFormError(null);
      invalidateAll();
      setReleaseEarlyOpen(false);
      setReleaseEarlyReason("");
      toast({
        variant: "success",
        title: "Early medicine release approved",
        description: "Reception can now hand over clinic medicines before full payment.",
      });
    },
    onError: (err) => {
      setReleaseEarlyOpen(false);
      setFormError(getPlainErrorMessage(err));
    },
  });

  const closeBalanceMutation = useMutation({
    mutationFn: () => clinicalApi.closeVisitWithBalance(visitId, closeBalanceReason.trim()),
    onSuccess: () => {
      setFormError(null);
      invalidateAll();
      setCloseBalanceOpen(false);
      setCloseBalanceReason("");
      toast({
        variant: "info",
        title: "Visit closed with unpaid balance",
        description: "The invoice remains in outstanding balances.",
      });
    },
    onError: (err) => {
      setCloseBalanceOpen(false);
      setFormError(getPlainErrorMessage(err));
    },
  });

  if (!canAccess) {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-lg">
        <Card>
          <CardContent className="flex flex-col items-start gap-md py-xl">
            <div className="flex items-center gap-sm text-alert-danger-text">
              <Lock className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
              <h2 className="font-title text-section-title">You do not have access</h2>
            </div>
            <p className="font-body text-body-md text-text-secondary">
              Visit billing and medicine handover are restricted to Receptionist and Admin staff.
            </p>
            <Button variant="secondary" asChild>
              <Link to={user?.role === "accountant" ? "/billing" : "/appointments?view=queue"}>
                Go back
              </Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (billQuery.isLoading) {
    return (
      <div className="flex flex-col gap-md">
        <div className="h-24 animate-pulse rounded border border-border bg-surface" />
        <div className="h-64 animate-pulse rounded border border-border bg-surface" />
      </div>
    );
  }

  if (billQuery.isError || !bill) {
    return (
      <Card>
        <CardContent className="flex flex-col items-start gap-md py-xl">
          <div className="flex items-center gap-sm text-alert-danger-text">
            <AlertCircle className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
            <h2 className="font-title text-section-title">Could not load visit bill</h2>
          </div>
          <p className="font-body text-body-md text-text-secondary">
            {getPlainErrorMessage(billQuery.error, "Visit bill was not found.")}
          </p>
          <Button variant="secondary" asChild>
            <Link to="/appointments?view=queue">Back to today&apos;s queue</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  const visit = bill.visit;
  const isPreview = bill.mode === "preview";
  const treatmentInv = bill.treatment_invoice ?? issuedInvoiceForPay;
  const consultationInv = bill.consultation_invoice;
  const previewSubtotal = bill.preview_lines.reduce((s, l) => s + l.line_total, 0);

  const selectedPolicy =
    eligiblePolicies.find((p) => p.id === selectedPolicyId) ?? null;
  const ineligiblePolicies = bill.patient_insurances.filter((p) => !p.eligibility?.eligible);

  const activeCoveragePreview: CoveragePreviewResult | null =
    coveragePreviewQuery.data?.data ??
    (discountAmount === 0 && effectivePreviewPolicyId === (bill.selected_policy_id ?? null)
      ? (bill.coverage_preview ?? null)
      : null);

  const previewInsurerTotal = manualAdjustOpen
    ? manualInsuranceAmount
    : (activeCoveragePreview?.insurer_total ?? 0);
  const previewPatientShareBeforeDiscount = Math.max(0, previewSubtotal - previewInsurerTotal);
  const previewPatientTotal = manualAdjustOpen
    ? Math.max(0, previewPatientShareBeforeDiscount - discountAmount)
    : (activeCoveragePreview?.patient_total ?? Math.max(0, previewPatientShareBeforeDiscount - discountAmount));

  const previewError = coveragePreviewQuery.isError
    ? getPlainErrorMessage(coveragePreviewQuery.error)
    : null;

  const overDiscountLimit = requiresDiscountApproval(
    discountAmount,
    bill.discount_approval_limit,
    user?.role
  );
  const discountExceedsPatientShare = discountAmount > previewPatientShareBeforeDiscount;
  const missingDiscountReason = discountAmount > 0 && discountReason.trim().length === 0;
  const needsSelfPayReason =
    !manualAdjustOpen && !applyInsurance && eligiblePolicies.length > 0 && bill.preview_lines.length > 0;
  const missingSelfPayReason = needsSelfPayReason && selfPayReason.trim().length < 3;
  const manualInvalid =
    manualAdjustOpen &&
    (manualInsuranceAmount > previewSubtotal ||
      manualReason.trim().length < 3 ||
      (manualInsuranceAmount > 0 && manualInsuranceProviderName.trim().length === 0));

  const canSubmitIssue =
    !issueMutation.isPending &&
    !overDiscountLimit &&
    !discountExceedsPatientShare &&
    !missingDiscountReason &&
    !missingSelfPayReason &&
    !manualInvalid &&
    !previewError;

  const canHandleMedicines =
    visit.status === "awaiting_medicine" ||
    (visit.status === "awaiting_payment" && visit.medicine_released_early);
  const pendingMedicines = bill.medicines.filter((m) => m.collection_status === "pending");

  const activeTreatmentTotal = isPreview ? previewPatientTotal : bill.combined.treatment_total;
  const activeTreatmentBalance = isPreview ? previewPatientTotal : bill.combined.treatment_balance;
  const activeTreatmentInsurer = isPreview ? previewInsurerTotal : bill.combined.treatment_insurance;
  const combinedTotal = bill.combined.consultation_total + activeTreatmentTotal;
  const combinedPaid = bill.combined.consultation_paid + bill.combined.treatment_paid;
  const combinedBalance = bill.combined.consultation_balance + activeTreatmentBalance;
  const visitHasInsurerShare =
    (consultationInv?.insurance_amount ?? 0) + (treatmentInv?.insurance_amount ?? 0) > 0;

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-lg">
      {/* Top breadcrumb */}
      <div className="flex flex-wrap items-center justify-between gap-sm">
        <Link
          to="/appointments?view=queue"
          className="inline-flex items-center gap-xs font-label text-label-sm text-text-secondary hover:text-text-primary hover:underline"
        >
          <ArrowLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          <span>Back to today&apos;s queue</span>
        </Link>
        <div className="flex flex-wrap items-center gap-xs">
          {visit.prescription_id ? (
            <Button type="button" variant="secondary" size="sm" asChild>
              <a
                href={`${API_BASE}/prescriptions/${visit.prescription_id}/pdf`}
                target="_blank"
                rel="noopener"
              >
                <Printer className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>Print prescription</span>
              </a>
            </Button>
          ) : null}
          <Button type="button" variant="secondary" size="sm" asChild>
            <a
              href={`${API_BASE}/visits/${visit.id}/statement-pdf?format=a4`}
              target="_blank"
              rel="noopener"
            >
              <Receipt className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>Print statement (A4)</span>
            </a>
          </Button>
          <Button type="button" variant="secondary" size="sm" asChild>
            <a
              href={`${API_BASE}/visits/${visit.id}/statement-pdf?format=narrow`}
              target="_blank"
              rel="noopener"
            >
              <Printer className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>80mm statement</span>
            </a>
          </Button>
        </div>
      </div>

      {/* Patient & Visit Header */}
      <Card>
        <CardContent className="flex flex-col justify-between gap-md pt-lg sm:flex-row sm:items-center">
          <div className="flex flex-col gap-xs">
            <div className="flex flex-wrap items-center gap-sm">
              <h1 className="font-title text-page-title text-text-primary">
                Visit #{visit.id} Billing
              </h1>
              <Badge variant={visitStatusVariant(visit.status)}>
                {VISIT_STATUS_LABELS[visit.status]}
              </Badge>
              {visit.closed_with_balance ? (
                <Badge variant="overdue">Closed with balance</Badge>
              ) : null}
              {visit.medicine_released_early ? (
                <Badge variant="pending">Medicines released early</Badge>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-md font-body text-body-md text-text-secondary">
              <span>
                Patient:{" "}
                <Link
                  to={`/patients/${visit.patient_id}`}
                  className="font-medium text-text-primary hover:text-primary hover:underline"
                >
                  {visit.patient_name}
                </Link>{" "}
                ({visit.patient_number})
              </span>
              <span>Dentist: {visit.dentist_name}</span>
              {visit.sent_to_billing_at ? (
                <span>Sent to billing: {formatDateTime(visit.sent_to_billing_at)}</span>
              ) : null}
            </div>
          </div>

          {treatmentInv ? (
            <Button type="button" variant="link" size="sm" asChild>
              <Link to={`/billing/invoices/${treatmentInv.id}`}>
                <span>{treatmentInv.invoice_number}</span>
                <ExternalLink className="ml-xs h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              </Link>
            </Button>
          ) : null}
        </CardContent>
      </Card>

      {formError ? (
        <div
          role="alert"
          className="flex items-start gap-sm rounded border border-alert-danger-border bg-alert-danger-bg px-lg py-md font-body text-body-md text-alert-danger-text"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span>{formError}</span>
        </div>
      ) : null}

      {visit.closed_with_balance && visit.closed_with_balance_reason ? (
        <div className="flex items-start gap-sm rounded border border-status-pending-border bg-status-pending-bg px-lg py-md font-body text-body-md text-status-pending-text">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span>
            <strong>Closed with unpaid balance:</strong> {visit.closed_with_balance_reason}. The treatment invoice remains in outstanding balances.
          </span>
        </div>
      ) : null}

      {/* Combined Visit Bill Panel */}
      <div className="grid grid-cols-1 gap-lg lg:grid-cols-3 items-start">
        <div className="flex flex-col gap-lg lg:col-span-2">
          {/* Consultation Fee Card */}
          <Card>
            <CardHeader>
              <CardTitle>Consultation</CardTitle>
              {consultationInv ? (
                <Badge variant={invoiceBadgeVariant(consultationInv.status)}>
                  {invoiceStatusLabel(consultationInv.status)}
                </Badge>
              ) : (
                <Badge variant="neutral">Not required</Badge>
              )}
            </CardHeader>
            <CardContent>
              {consultationInv ? (
                <div className="flex flex-wrap items-center justify-between gap-md font-body text-body-md">
                  <div className="flex flex-col gap-xs">
                    <Link
                      to={`/billing/invoices/${consultationInv.id}`}
                      className="font-medium text-primary hover:underline tabular-nums"
                    >
                      {consultationInv.invoice_number}
                    </Link>
                    <span className="font-caption text-caption text-text-secondary">
                      Fee: {formatUGX(consultationInv.subtotal)} · Paid: {formatUGX(consultationInv.amount_paid)}
                      {consultationInv.insurance_amount > 0
                        ? ` · Insurance: ${formatUGX(consultationInv.insurance_amount)} (${consultationInv.insurance_provider_name ?? "Insured"})`
                        : ""}
                      {consultationInv.cleared_via === "waiver" ? " · Waived by Admin" : ""}
                    </span>
                  </div>
                  <div className="font-body text-body-semibold tabular-nums text-status-paid-text">
                    {consultationInv.balance === 0 ? "Settled (UGX 0 due)" : `${formatUGX(consultationInv.balance)} due`}
                  </div>
                </div>
              ) : (
                <p className="font-body text-body-md text-text-secondary">
                  No consultation invoice was required for this visit.
                </p>
              )}
            </CardContent>
          </Card>

          {/* Treatment & Clinic Medicines Lines Table */}
          <Card>
            <CardHeader>
              <CardTitle>
                {isPreview ? "Treatment lines (preview)" : "Treatment & clinic medicines"}
              </CardTitle>
              {treatmentInv ? (
                <Badge variant={invoiceBadgeVariant(treatmentInv.status)}>
                  {invoiceStatusLabel(treatmentInv.status)}
                </Badge>
              ) : null}
            </CardHeader>
            <CardContent>
              {isPreview ? (
                bill.preview_lines.length === 0 ? (
                  <p className="font-body text-body-md text-text-secondary">
                    No billable clinical services or clinic-supplied medicines were recorded for this visit. You can complete billing with no charge or return the visit to the doctor.
                  </p>
                ) : (
                  <div className="overflow-x-auto rounded border border-border">
                    <table className="w-full border-collapse text-left">
                      <thead>
                        <tr className="border-b border-border bg-surface-subtle">
                          <th className="px-md py-sm font-label text-label-sm uppercase text-text-secondary">Item</th>
                          <th className="px-md py-sm font-label text-label-sm uppercase text-text-secondary">Type</th>
                          <th className="px-md py-sm font-label text-label-sm uppercase text-text-secondary">Tooth</th>
                          <th className="px-md py-sm text-right font-label text-label-sm uppercase text-text-secondary">Qty</th>
                          <th className="px-md py-sm text-right font-label text-label-sm uppercase text-text-secondary">Unit price</th>
                          <th className="px-md py-sm text-right font-label text-label-sm uppercase text-text-secondary">Line total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {bill.preview_lines.map((line) => (
                          <tr key={`${line.kind}-${line.source_id}`}>
                            <td className="px-md py-sm font-body text-body-medium text-text-primary">
                              {line.description}
                            </td>
                            <td className="px-md py-sm">
                              <Badge variant="neutral">
                                {line.kind === "medicine" ? "Medicine" : "Service"}
                              </Badge>
                            </td>
                            <td className="px-md py-sm font-body text-body-md tabular-nums text-text-secondary">
                              {line.tooth_number || "—"}
                            </td>
                            <td className="px-md py-sm text-right font-body text-body-md tabular-nums">
                              {line.quantity}
                            </td>
                            <td className="px-md py-sm text-right font-body text-body-md tabular-nums text-text-secondary">
                              {formatUGX(line.unit_price)}
                            </td>
                            <td className="px-md py-sm text-right font-body text-body-medium tabular-nums">
                              {formatUGX(line.line_total)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
              ) : treatmentInv ? (
                <div className="overflow-x-auto rounded border border-border">
                  <table className="w-full border-collapse text-left">
                    <thead>
                      <tr className="border-b border-border bg-surface-subtle">
                        <th className="px-md py-sm font-label text-label-sm uppercase text-text-secondary">Item</th>
                        <th className="px-md py-sm font-label text-label-sm uppercase text-text-secondary">Tooth</th>
                        <th className="px-md py-sm text-right font-label text-label-sm uppercase text-text-secondary">Qty</th>
                        <th className="px-md py-sm text-right font-label text-label-sm uppercase text-text-secondary">Unit price</th>
                        <th className="px-md py-sm text-right font-label text-label-sm uppercase text-text-secondary">Line total</th>
                        {treatmentInv.insurance_amount > 0 ? (
                          <>
                            <th className="px-md py-sm font-label text-label-sm uppercase text-text-secondary">Coverage</th>
                            <th className="px-md py-sm text-right font-label text-label-sm uppercase text-text-secondary">Insurer</th>
                            <th className="px-md py-sm text-right font-label text-label-sm uppercase text-text-secondary">Patient</th>
                          </>
                        ) : null}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {treatmentInv.items.map((item) => (
                        <tr key={item.id}>
                          <td className="px-md py-sm font-body text-body-medium text-text-primary">
                            {item.description}
                          </td>
                          <td className="px-md py-sm font-body text-body-md tabular-nums text-text-secondary">
                            {item.tooth_number || "—"}
                          </td>
                          <td className="px-md py-sm text-right font-body text-body-md tabular-nums">
                            {item.quantity}
                          </td>
                          <td className="px-md py-sm text-right font-body text-body-md tabular-nums text-text-secondary">
                            {formatUGX(item.unit_price)}
                          </td>
                          <td className="px-md py-sm text-right font-body text-body-medium tabular-nums">
                            {formatUGX(item.line_total)}
                          </td>
                          {treatmentInv.insurance_amount > 0 ? (
                            <>
                              <td className="px-md py-sm">
                                {item.coverage_status === "excluded" ? (
                                  <Badge variant="overdue">Excluded</Badge>
                                ) : item.coverage_status === "covered" ? (
                                  <Badge variant="paid">Covered</Badge>
                                ) : (
                                  <span className="font-caption text-caption text-text-secondary">—</span>
                                )}
                              </td>
                              <td className="px-md py-sm text-right font-body text-body-md tabular-nums text-text-primary">
                                {formatUGX(item.insurer_amount ?? 0)}
                              </td>
                              <td className="px-md py-sm text-right font-body text-body-medium tabular-nums text-text-primary">
                                {formatUGX(item.patient_amount ?? item.line_total)}
                              </td>
                            </>
                          ) : null}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="font-body text-body-md text-text-secondary">
                  Completed with no treatment invoice (no billable services or clinic-supplied medicines).
                </p>
              )}
            </CardContent>
          </Card>

          {/* Insurance Coverage Card (Preview Mode — above Adjustments) */}
          {isPreview && bill.preview_lines.length > 0 ? (
            <Card>
              <CardHeader className="flex-wrap gap-sm">
                <div className="flex items-center gap-sm">
                  <ShieldCheck className="h-4 w-4 text-primary" strokeWidth={1.75} aria-hidden="true" />
                  <CardTitle>Insurance</CardTitle>
                </div>
                {eligiblePolicies.length > 0 && !manualAdjustOpen ? (
                  <label className="inline-flex cursor-pointer items-center gap-xs font-body text-body-medium text-text-primary">
                    <input
                      type="checkbox"
                      role="switch"
                      aria-label="Apply insurance"
                      checked={applyInsurance}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setApplyInsurance(checked);
                        if (checked && !selectedPolicyId && eligiblePolicies.length > 0) {
                          setSelectedPolicyId(eligiblePolicies[0].id);
                        }
                      }}
                    />
                    <span>Apply insurance</span>
                  </label>
                ) : null}
              </CardHeader>
              <CardContent className="flex flex-col gap-md">
                {eligiblePolicies.length > 0 ? (
                  <>
                    {eligiblePolicies.length > 1 ? (
                      <FormField label="Insurance policy" htmlFor="vb-policy-select">
                        <Select
                          disabled={!applyInsurance || manualAdjustOpen}
                          value={selectedPolicyId ? String(selectedPolicyId) : ""}
                          onValueChange={(v) => {
                            const id = Number(v);
                            setSelectedPolicyId(id);
                            setCardSeenChecked(
                              Boolean(bill.card_already_seen && id === visit.patient_insurance_id)
                            );
                          }}
                        >
                          <SelectTrigger id="vb-policy-select">
                            <SelectValue placeholder="Choose eligible policy" />
                          </SelectTrigger>
                          <SelectContent>
                            {eligiblePolicies.map((p) => (
                              <SelectItem key={p.id} value={String(p.id)}>
                                {p.provider_name} · #{p.member_number} (Co-pay{" "}
                                {p.effective_copay_percent ?? p.provider_default_copay_percent ?? 0}%)
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </FormField>
                    ) : selectedPolicy ? (
                      <div className="flex flex-wrap items-center justify-between gap-sm rounded border border-border bg-surface-subtle/50 px-md py-sm">
                        <div className="flex flex-wrap items-center gap-sm">
                          <span className="font-body text-body-semibold text-text-primary">
                            {selectedPolicy.provider_name}
                          </span>
                          <span className="font-body text-body-md tabular-nums text-text-secondary">
                            Member #{selectedPolicy.member_number}
                          </span>
                          <Badge variant="paid">Verified</Badge>
                          <Badge variant="neutral">
                            Co-pay{" "}
                            {selectedPolicy.effective_copay_percent ??
                              selectedPolicy.provider_default_copay_percent ??
                              0}
                            %
                          </Badge>
                        </div>
                        {bill.card_already_seen && selectedPolicy.id === visit.patient_insurance_id ? (
                          <span className="font-caption text-caption text-status-paid-text">
                            Card checked
                            {visit.insurance_card_seen_by_name
                              ? ` by ${visit.insurance_card_seen_by_name}`
                              : ""}
                          </span>
                        ) : null}
                      </div>
                    ) : null}

                    {/* Card check checkbox only when not already confirmed for this policy */}
                    {applyInsurance &&
                    selectedPolicy &&
                    !manualAdjustOpen &&
                    !(bill.card_already_seen && selectedPolicy.id === visit.patient_insurance_id) ? (
                      <label className="inline-flex cursor-pointer items-center gap-sm font-body text-body-md text-text-primary">
                        <input
                          type="checkbox"
                          checked={cardSeenChecked}
                          onChange={(e) => setCardSeenChecked(e.target.checked)}
                        />
                        <span>I have seen the patient&apos;s insurance card for this policy</span>
                      </label>
                    ) : null}

                    {/* Switching insurance off requires a reason */}
                    {needsSelfPayReason ? (
                      <FormField
                        label="Reason for billing as self-pay"
                        htmlFor="vb-self-pay-reason"
                        required
                        error={
                          missingSelfPayReason
                            ? "Enter a reason (at least 3 characters) to bill as self-pay."
                            : undefined
                        }
                      >
                        <Input
                          id="vb-self-pay-reason"
                          value={selfPayReason}
                          onChange={(e) => setSelfPayReason(e.target.value)}
                          placeholder="e.g. Patient chose to pay cash for this visit"
                        />
                      </FormField>
                    ) : null}

                    {/* Backend-computed per-line coverage split table */}
                    {!manualAdjustOpen && activeCoveragePreview && activeCoveragePreview.lines.length > 0 ? (
                      <div className="overflow-x-auto rounded border border-border">
                        <table className="w-full border-collapse text-left">
                          <thead>
                            <tr className="border-b border-border bg-surface-subtle">
                              <th className="px-md py-sm font-label text-label-sm uppercase text-text-secondary">Line</th>
                              <th className="px-md py-sm font-label text-label-sm uppercase text-text-secondary">Coverage</th>
                              <th className="px-md py-sm text-right font-label text-label-sm uppercase text-text-secondary">Insurer pays</th>
                              <th className="px-md py-sm text-right font-label text-label-sm uppercase text-text-secondary">Patient pays</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border">
                            {activeCoveragePreview.lines.map((line, idx) => (
                              <tr key={`${line.kind ?? "l"}-${line.source_id ?? idx}`}>
                                <td className="px-md py-sm font-body text-body-medium text-text-primary">
                                  {line.description}
                                </td>
                                <td className="px-md py-sm">
                                  {line.coverage_status === "covered" ? (
                                    <Badge variant="paid">Covered</Badge>
                                  ) : line.coverage_status === "excluded" ? (
                                    <Badge variant="overdue">Excluded</Badge>
                                  ) : (
                                    <Badge variant="neutral">Self-pay</Badge>
                                  )}
                                </td>
                                <td className="px-md py-sm text-right font-body text-body-md tabular-nums text-text-primary">
                                  {formatUGX(line.insurer_amount)}
                                </td>
                                <td className="px-md py-sm text-right font-body text-body-medium tabular-nums text-text-primary">
                                  {formatUGX(line.patient_amount)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : null}

                    {previewError ? (
                      <div
                        role="alert"
                        className="rounded border border-alert-danger-border bg-alert-danger-bg px-md py-sm font-body text-body-md text-alert-danger-text"
                      >
                        {previewError}
                      </div>
                    ) : null}

                    {/* Insurance summary bar */}
                    <div className="grid grid-cols-1 gap-sm rounded border border-border bg-background p-md sm:grid-cols-3">
                      <div className="flex flex-col">
                        <span className="font-caption text-caption text-text-secondary">Insurer pays (claim)</span>
                        <span className="font-body text-body-semibold tabular-nums text-primary">
                          {formatUGX(previewInsurerTotal)}
                        </span>
                      </div>
                      <div className="flex flex-col">
                        <span className="font-caption text-caption text-text-secondary">Discount</span>
                        <span className="font-body text-body-semibold tabular-nums text-text-primary">
                          {formatUGX(discountAmount)}
                        </span>
                      </div>
                      <div className="flex flex-col">
                        <span className="font-caption text-caption text-text-secondary">Patient pays</span>
                        <span className="font-body text-body-semibold tabular-nums text-text-primary">
                          {formatUGX(previewPatientTotal)}
                        </span>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="flex flex-col gap-sm">
                    {ineligiblePolicies.length > 0 ? (
                      <div className="rounded border border-status-pending-border bg-status-pending-bg px-md py-sm font-body text-body-md text-status-pending-text">
                        <strong>No eligible insurance policy:</strong>{" "}
                        {ineligiblePolicies
                          .map(
                            (p) =>
                              `${p.provider_name}: ${p.eligibility?.message ?? p.eligibility?.reason ?? "Not eligible"}`
                          )
                          .join(" · ")}
                      </div>
                    ) : (
                      <p className="font-body text-body-md text-text-secondary">
                        No insurance policy on file for this patient. You can issue this bill as self-pay or add a policy first.
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-md">
                      {ineligiblePolicies.some(
                        (p) => p.eligibility?.reason === "unverified" && p.member_number.trim() !== ""
                      ) ? (
                        <Link
                          to={`/patients/${visit.patient_id}?tab=billing`}
                          className="font-label text-label-sm text-primary hover:underline"
                        >
                          Verify now
                        </Link>
                      ) : null}
                      <Link
                        to={`/patients/${visit.patient_id}?tab=billing`}
                        className="font-label text-label-sm text-primary hover:underline"
                      >
                        Add policy
                      </Link>
                    </div>
                  </div>
                )}

                {/* Admin-only manual override */}
                {isAdmin ? (
                  <div className="border-t border-border pt-sm">
                    {!manualAdjustOpen ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setManualAdjustOpen(true);
                          setManualInsuranceAmount(previewInsurerTotal);
                          setManualInsuranceProviderName(selectedPolicy?.provider_name ?? "");
                          setManualReason("");
                        }}
                      >
                        <span>Adjust insurer share (Admin override)</span>
                      </Button>
                    ) : (
                      <div className="flex flex-col gap-md rounded border border-status-pending-border bg-status-pending-bg/40 p-md">
                        <div className="flex items-center justify-between">
                          <span className="font-label text-label-sm text-text-primary">
                            Manual insurer share override (audited)
                          </span>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setManualAdjustOpen(false)}
                          >
                            Use automatic split
                          </Button>
                        </div>
                        <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
                          <FormField
                            label="Insurer share (UGX)"
                            htmlFor="vb-manual-ins"
                            error={
                              manualInsuranceAmount > previewSubtotal
                                ? "Cannot exceed subtotal."
                                : undefined
                            }
                          >
                            <MoneyInput
                              id="vb-manual-ins"
                              value={manualInsuranceAmount}
                              onChange={setManualInsuranceAmount}
                            />
                          </FormField>
                          <FormField label="Insurance provider" htmlFor="vb-manual-prov" required>
                            <Input
                              id="vb-manual-prov"
                              value={manualInsuranceProviderName}
                              onChange={(e) => setManualInsuranceProviderName(e.target.value)}
                              placeholder="Provider name"
                            />
                          </FormField>
                        </div>
                        <FormField
                          label="Reason for manual adjustment"
                          htmlFor="vb-manual-reason"
                          required
                          error={
                            manualReason.trim().length < 3
                              ? "Reason must be at least 3 characters."
                              : undefined
                          }
                        >
                          <Input
                            id="vb-manual-reason"
                            value={manualReason}
                            onChange={(e) => setManualReason(e.target.value)}
                            placeholder="e.g. Insurer confirmed special tariff cap"
                          />
                        </FormField>
                      </div>
                    )}
                  </div>
                ) : null}
              </CardContent>
            </Card>
          ) : null}

          {/* Adjustments Card (Preview Mode Only) */}
          {isPreview ? (
            <Card>
              <CardHeader>
                <CardTitle>Adjustments</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-md">
                {bill.preview_lines.length === 0 ? (
                  <FormField label="No-charge billing note (optional)" htmlFor="vb-no-charge-note">
                    <Input
                      id="vb-no-charge-note"
                      value={noChargeNote}
                      onChange={(e) => setNoChargeNote(e.target.value)}
                      placeholder="e.g. Review-only consultation, no additional procedures"
                    />
                  </FormField>
                ) : (
                  <>
                    <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
                      <FormField
                        label="Discount (UGX)"
                        htmlFor="vb-discount"
                        hint={
                          isReceptionist
                            ? `Receptionist limit: ${formatUGX(bill.discount_approval_limit)} · Max patient share: ${formatUGX(previewPatientShareBeforeDiscount)}`
                            : `Admin unlimited · Max patient share: ${formatUGX(previewPatientShareBeforeDiscount)}`
                        }
                        error={
                          discountExceedsPatientShare
                            ? `Discount cannot exceed the patient's share (${formatUGX(previewPatientShareBeforeDiscount)}).`
                            : overDiscountLimit
                              ? `Discounts above ${formatUGX(bill.discount_approval_limit)} require Admin or Accountant approval.`
                              : undefined
                        }
                      >
                        <MoneyInput
                          id="vb-discount"
                          value={discountAmount}
                          onChange={setDiscountAmount}
                        />
                      </FormField>

                      <FormField
                        label="Discount reason"
                        htmlFor="vb-discount-reason"
                        required={discountAmount > 0}
                        error={
                          missingDiscountReason ? "Enter a reason when applying a discount." : undefined
                        }
                      >
                        <Input
                          id="vb-discount-reason"
                          disabled={discountAmount <= 0}
                          value={discountReason}
                          onChange={(e) => setDiscountReason(e.target.value)}
                          placeholder="e.g. Returning patient courtesy"
                        />
                      </FormField>
                    </div>

                    <div className="max-w-xs">
                      <FormField label="Due date" htmlFor="vb-due-date">
                        <DatePicker id="vb-due-date" value={dueDate} onChange={setDueDate} />
                      </FormField>
                    </div>
                  </>
                )}

                <div className="mt-sm flex flex-wrap items-center justify-between gap-sm border-t border-border pt-md">
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      setReturnReason("");
                      setReturnOpen(true);
                    }}
                  >
                    <RotateCcw className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    <span>Return to doctor</span>
                  </Button>

                  <div className="flex flex-wrap items-center gap-sm">
                    <Button
                      type="button"
                      variant={bill.preview_lines.length > 0 && previewPatientTotal > 0 ? "secondary" : "primary"}
                      disabled={!canSubmitIssue}
                      onClick={() => {
                        setOpenPaymentAfterIssue(false);
                        issueMutation.mutate();
                      }}
                    >
                      <span>
                        {issueMutation.isPending && !openPaymentAfterIssue
                          ? "Issuing..."
                          : bill.preview_lines.length === 0
                            ? "Complete (no charge)"
                            : "Issue bill"}
                      </span>
                    </Button>
                    {bill.preview_lines.length > 0 && previewPatientTotal > 0 ? (
                      <Button
                        type="button"
                        variant="primary"
                        disabled={!canSubmitIssue}
                        onClick={() => {
                          setOpenPaymentAfterIssue(true);
                          issueMutation.mutate();
                        }}
                      >
                        <CreditCard className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                        <span>
                          {issueMutation.isPending && openPaymentAfterIssue
                            ? "Issuing..."
                            : "Issue and take payment"}
                        </span>
                      </Button>
                    ) : null}
                  </div>
                </div>
              </CardContent>
            </Card>
          ) : null}

          {/* Insurance Visit Form Section (shown after issue or whenever visit has an insurer share) */}
          {visitHasInsurerShare || bill.insurance_form?.needed ? (
            <InsuranceVisitFormCard
              visitId={visit.id}
              patientName={visit.patient_name}
              initialSummary={bill.insurance_form}
            />
          ) : null}

          {/* Payment History Section (After Issuing) */}
          {!isPreview && treatmentInv ? (
            <Card>
              <CardHeader className="flex-wrap gap-sm">
                <CardTitle>Treatment payments</CardTitle>
                {treatmentInv.balance > 0 && treatmentInv.status !== "void" ? (
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={() => {
                      setIssuedInvoiceForPay(treatmentInv);
                      setPaymentModalOpen(true);
                    }}
                  >
                    <CreditCard className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                    <span>Take payment ({formatUGX(treatmentInv.balance)})</span>
                  </Button>
                ) : null}
              </CardHeader>
              <CardContent>
                {treatmentInv.payments.length === 0 ? (
                  <p className="font-body text-body-md text-text-secondary">
                    No payments recorded on {treatmentInv.invoice_number} yet.
                  </p>
                ) : (
                  <div className="overflow-x-auto rounded border border-border">
                    <table className="w-full border-collapse text-left">
                      <thead>
                        <tr className="border-b border-border bg-surface-subtle">
                          <th className="px-md py-sm font-label text-label-sm uppercase text-text-secondary">Receipt</th>
                          <th className="px-md py-sm font-label text-label-sm uppercase text-text-secondary">Date</th>
                          <th className="px-md py-sm font-label text-label-sm uppercase text-text-secondary">Method</th>
                          <th className="px-md py-sm text-right font-label text-label-sm uppercase text-text-secondary">Amount</th>
                          <th className="px-md py-sm text-right font-label text-label-sm uppercase text-text-secondary">Receipt PDF</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {treatmentInv.payments.map((p) => (
                          <tr key={p.id}>
                            <td className="px-md py-sm font-body text-body-medium tabular-nums">
                              {p.receipt_number}
                            </td>
                            <td className="px-md py-sm font-body text-body-md text-text-secondary">
                              {formatDateTime(p.paid_at)}
                            </td>
                            <td className="px-md py-sm font-body text-body-md capitalize text-text-secondary">
                              {p.method.replace("_", " ")}
                            </td>
                            <td className="px-md py-sm text-right font-body text-body-medium tabular-nums">
                              {formatUGX(p.amount)}
                            </td>
                            <td className="px-md py-sm text-right">
                              {p.amount > 0 ? (
                                <Button type="button" variant="ghost" size="sm" asChild>
                                  <a
                                    href={`${API_BASE}/payments/${p.id}/receipt-pdf?format=narrow`}
                                    target="_blank"
                                    rel="noopener"
                                  >
                                    <Printer className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                                    <span>Receipt</span>
                                  </a>
                                </Button>
                              ) : (
                                <span className="font-caption text-caption text-text-secondary">Reversal</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          ) : null}

          {/* Medicine Handover Section */}
          {!isPreview && (bill.medicines.length > 0 || bill.external_medicines_count > 0) ? (
            <Card id="medicines">
              <CardHeader className="flex-wrap gap-sm">
                <div className="flex flex-col gap-xs">
                  <CardTitle>Clinic medicines handover</CardTitle>
                  {bill.external_medicines_count > 0 ? (
                    <span className="font-caption text-caption text-text-secondary">
                      {bill.external_medicines_count} external (buy elsewhere) medicine(s) on the prescription are not dispensed by the clinic.
                    </span>
                  ) : null}
                </div>
                <div className="flex flex-wrap items-center gap-xs">
                  {canHandleMedicines && pendingMedicines.length > 0 ? (
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      disabled={handOverMutation.isPending}
                      onClick={() => handOverMutation.mutate({ all: true })}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                      <span>Hand over all ({pendingMedicines.length})</span>
                    </Button>
                  ) : null}
                </div>
              </CardHeader>
              <CardContent className="flex flex-col gap-md">
                {visit.status === "awaiting_payment" && !visit.medicine_released_early && bill.medicines.length > 0 ? (
                  <div
                    role="status"
                    className="flex items-start gap-sm rounded border border-status-pending-border bg-status-pending-bg px-md py-sm font-body text-body-md text-status-pending-text"
                  >
                    <Lock className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    <span>
                      The bill has not been paid yet. Record full payment to unlock medicine handover
                      {isAdmin ? ", or use Release medicines early below." : "."}
                    </span>
                  </div>
                ) : null}

                {visit.medicine_released_early && visit.medicine_released_early_reason ? (
                  <div className="flex items-start gap-sm rounded border border-border bg-surface-subtle px-md py-sm font-body text-body-md text-text-secondary">
                    <Pill className="mt-0.5 h-4 w-4 shrink-0 text-primary" strokeWidth={1.75} aria-hidden="true" />
                    <span>
                      Early release approved by {visit.medicine_released_early_by_name ?? "Admin"}: {visit.medicine_released_early_reason}
                    </span>
                  </div>
                ) : null}

                {bill.medicines.length === 0 ? (
                  <p className="font-body text-body-md text-text-secondary">
                    No clinic-supplied medicines on this visit.
                  </p>
                ) : (
                  <div className="overflow-x-auto rounded border border-border">
                    <table className="w-full border-collapse text-left">
                      <thead>
                        <tr className="border-b border-border bg-surface-subtle">
                          <th className="px-md py-sm font-label text-label-sm uppercase text-text-secondary">Medicine</th>
                          <th className="px-md py-sm font-label text-label-sm uppercase text-text-secondary">Dose</th>
                          <th className="px-md py-sm text-right font-label text-label-sm uppercase text-text-secondary">Qty</th>
                          <th className="px-md py-sm font-label text-label-sm uppercase text-text-secondary">Status</th>
                          <th className="px-md py-sm text-right font-label text-label-sm uppercase text-text-secondary">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {bill.medicines.map((med) => (
                          <tr key={med.id}>
                            <td className="px-md py-sm">
                              <div className="flex flex-col">
                                <span className="font-body text-body-medium text-text-primary">
                                  {med.medicine_name}
                                  {med.strength ? ` ${med.strength}` : ""}
                                </span>
                                {med.not_collected_reason ? (
                                  <span className="font-caption text-caption text-text-secondary">
                                    Reason: {med.not_collected_reason}
                                  </span>
                                ) : null}
                              </div>
                            </td>
                            <td className="px-md py-sm font-body text-body-md text-text-secondary">
                              {med.dose} · {med.frequency}
                            </td>
                            <td className="px-md py-sm text-right font-body text-body-md tabular-nums">
                              {med.quantity}
                            </td>
                            <td className="px-md py-sm whitespace-nowrap">
                              <Badge
                                variant={
                                  med.collection_status === "handed_over"
                                    ? "paid"
                                    : med.collection_status === "not_collected"
                                      ? "neutral"
                                      : "pending"
                                }
                              >
                                {med.collection_status === "handed_over"
                                  ? "Handed over"
                                  : med.collection_status === "not_collected"
                                    ? "Not collected"
                                    : "Pending"}
                              </Badge>
                            </td>
                            <td className="px-md py-sm text-right whitespace-nowrap">
                              {med.collection_status === "pending" ? (
                                <div className="inline-flex items-center gap-xs">
                                  <Button
                                    type="button"
                                    variant="primary"
                                    size="sm"
                                    disabled={!canHandleMedicines || handOverMutation.isPending}
                                    onClick={() => handOverMutation.mutate({ item_ids: [med.id] })}
                                  >
                                    <span>Hand over</span>
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="secondary"
                                    size="sm"
                                    disabled={!canHandleMedicines || notCollectedMutation.isPending}
                                    onClick={() => {
                                      setNotCollectedReason("");
                                      setNotCollectedItem(med);
                                    }}
                                  >
                                    <XCircle className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                                    <span>Not collected</span>
                                  </Button>
                                </div>
                              ) : (
                                <span className="font-caption text-caption text-text-secondary">
                                  {med.handed_over_at ? formatDateTime(med.handed_over_at) : "Recorded"}
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          ) : null}
        </div>

        {/* Right Column: Combined Visit Bill Summary + Admin Exceptions */}
        <aside className="flex flex-col gap-lg lg:col-span-1">
          <Card>
            <CardHeader>
              <CardTitle>Visit bill summary</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-sm font-body text-body-md">
              <div className="flex items-center justify-between">
                <span className="text-text-secondary">Consultation total</span>
                <span className="tabular-nums">{formatUGX(bill.combined.consultation_total)}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-text-secondary">Treatment subtotal</span>
                <span className="tabular-nums">
                  {formatUGX(isPreview ? previewSubtotal : bill.combined.treatment_subtotal)}
                </span>
              </div>
              {(isPreview ? discountAmount : bill.combined.treatment_discount) > 0 ? (
                <div className="flex items-center justify-between">
                  <span className="text-text-secondary">Discount</span>
                  <span className="tabular-nums">
                    - {formatUGX(isPreview ? discountAmount : bill.combined.treatment_discount)}
                  </span>
                </div>
              ) : null}
              {activeTreatmentInsurer > 0 ? (
                <div className="flex items-center justify-between">
                  <span className="text-text-secondary">Insurer share (claim)</span>
                  <span className="tabular-nums text-primary">
                    - {formatUGX(activeTreatmentInsurer)}
                  </span>
                </div>
              ) : null}
              <div className="flex items-center justify-between border-t border-border pt-sm font-semibold">
                <span>Patient pays (combined)</span>
                <span className="tabular-nums">{formatUGX(combinedTotal)}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-text-secondary">Paid so far</span>
                <span className="tabular-nums text-status-paid-text">{formatUGX(combinedPaid)}</span>
              </div>
              <div className="flex items-center justify-between border-t border-border pt-sm">
                <span className="font-title text-card-title text-text-primary">
                  {isPreview ? "Balance after issue" : "Balance due"}
                </span>
                <span
                  className={
                    combinedBalance > 0
                      ? "font-metric text-metric-value tabular-nums text-status-overdue-text"
                      : "font-metric text-metric-value tabular-nums text-status-paid-text"
                  }
                >
                  {formatUGX(combinedBalance)}
                </span>
              </div>
              {treatmentInv?.due_date ? (
                <p className="mt-xs font-caption text-caption text-text-secondary">
                  Due date: {formatDate(treatmentInv.due_date)}
                </p>
              ) : null}
            </CardContent>
          </Card>

          {/* Admin-only Exceptions Card */}
          {isAdmin && (visit.status === "awaiting_payment" || visit.status === "awaiting_medicine") ? (
            <Card>
              <CardHeader>
                <div className="flex items-center gap-xs">
                  <ShieldAlert className="h-4 w-4 text-status-pending-text" strokeWidth={1.75} aria-hidden="true" />
                  <CardTitle>Admin exceptions</CardTitle>
                </div>
              </CardHeader>
              <CardContent className="flex flex-col gap-sm">
                {visit.status === "awaiting_payment" && !visit.medicine_released_early && bill.medicines.length > 0 ? (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      setReleaseEarlyReason("");
                      setReleaseEarlyOpen(true);
                    }}
                  >
                    <Pill className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    <span>Release medicines early</span>
                  </Button>
                ) : null}
                <Button
                  type="button"
                  variant="destructive"
                  onClick={() => {
                    setCloseBalanceReason("");
                    setCloseBalanceOpen(true);
                  }}
                >
                  <AlertTriangle className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  <span>Close with balance</span>
                </Button>
              </CardContent>
            </Card>
          ) : null}
        </aside>
      </div>

      {/* Payment Modal (reuses shared RecordPaymentModal) */}
      {treatmentInv ? (
        <RecordPaymentModal
          open={paymentModalOpen}
          onOpenChange={setPaymentModalOpen}
          invoiceId={treatmentInv.id}
          invoiceNumber={treatmentInv.invoice_number}
          patientName={visit.patient_name}
          balance={treatmentInv.balance}
          showReceiptStepOnSuccess
          onSuccess={() => {
            invalidateAll();
          }}
        />
      ) : null}

      {/* Return to doctor modal */}
      <Modal open={returnOpen} onOpenChange={setReturnOpen}>
        <ModalContent
          title="Return visit to doctor"
          description="Unlock clinical records so the dentist can correct services, medicines, or notes before billing."
        >
          <FormField label="Reason" htmlFor="vb-return-reason" required>
            <Textarea
              id="vb-return-reason"
              value={returnReason}
              onChange={(e) => setReturnReason(e.target.value)}
              placeholder="e.g. Missing extraction procedure or wrong tooth recorded"
            />
          </FormField>
          <ModalFooter>
            <Button type="button" variant="secondary" onClick={() => setReturnOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={returnReason.trim().length < 3 || returnMutation.isPending}
              onClick={() => returnMutation.mutate()}
            >
              {returnMutation.isPending ? "Returning..." : "Return to doctor"}
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      {/* Mark medicine not collected modal */}
      <Modal
        open={Boolean(notCollectedItem)}
        onOpenChange={(open) => !open && setNotCollectedItem(null)}
      >
        <ModalContent
          title="Mark medicine not collected"
          description={
            notCollectedItem
              ? `Record why "${notCollectedItem.medicine_name}" was not collected. No automatic refund is issued.`
              : ""
          }
        >
          <FormField label="Reason" htmlFor="vb-nc-reason" required>
            <Textarea
              id="vb-nc-reason"
              value={notCollectedReason}
              onChange={(e) => setNotCollectedReason(e.target.value)}
              placeholder="e.g. Patient already has stock at home or chose to buy later"
            />
          </FormField>
          <ModalFooter>
            <Button type="button" variant="secondary" onClick={() => setNotCollectedItem(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={notCollectedReason.trim().length < 3 || notCollectedMutation.isPending}
              onClick={() => notCollectedMutation.mutate()}
            >
              {notCollectedMutation.isPending ? "Saving..." : "Confirm not collected"}
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      {/* Admin: Release medicines early modal */}
      <Modal open={releaseEarlyOpen} onOpenChange={setReleaseEarlyOpen}>
        <ModalContent
          title="Release medicines early"
          description="Admin exception: allow handing over clinic medicines while a balance is still unpaid. Logged in the financial audit trail."
        >
          <FormField label="Reason" htmlFor="vb-early-reason" required>
            <Textarea
              id="vb-early-reason"
              value={releaseEarlyReason}
              onChange={(e) => setReleaseEarlyReason(e.target.value)}
              placeholder="e.g. Approved corporate guarantee, payment settling tomorrow"
            />
          </FormField>
          <ModalFooter>
            <Button type="button" variant="secondary" onClick={() => setReleaseEarlyOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={releaseEarlyReason.trim().length < 3 || releaseEarlyMutation.isPending}
              onClick={() => releaseEarlyMutation.mutate()}
            >
              {releaseEarlyMutation.isPending ? "Approving..." : "Approve early release"}
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      {/* Admin: Close with balance modal */}
      <Modal open={closeBalanceOpen} onOpenChange={setCloseBalanceOpen}>
        <ModalContent
          title="Close visit with unpaid balance"
          description="Marks the visit completed while leaving the treatment invoice open in outstanding balances. Logged in the financial audit trail."
        >
          <FormField label="Reason" htmlFor="vb-cwb-reason" required>
            <Textarea
              id="vb-cwb-reason"
              value={closeBalanceReason}
              onChange={(e) => setCloseBalanceReason(e.target.value)}
              placeholder="e.g. Patient agreed to pay remaining balance next week"
            />
          </FormField>
          <ModalFooter>
            <Button type="button" variant="secondary" onClick={() => setCloseBalanceOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={closeBalanceReason.trim().length < 3 || closeBalanceMutation.isPending}
              onClick={() => closeBalanceMutation.mutate()}
            >
              {closeBalanceMutation.isPending ? "Closing..." : "Close with balance"}
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </div>
  );
}
