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
  XCircle,
} from "lucide-react";
import {
  clinicalApi,
  type Invoice,
  type VisitBillMedicineItem,
} from "@/api";
import { RecordPaymentModal } from "@/components/billing/record-payment-modal";
import { useAuth } from "@/context/auth-context";
import { getPlainErrorMessage } from "@/lib/api-errors";
import { calculateInvoiceTotals, requiresDiscountApproval } from "@/lib/billing-math";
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

  // Adjustments form state (preview mode)
  const [discountAmount, setDiscountAmount] = React.useState(0);
  const [discountReason, setDiscountReason] = React.useState("");
  const [insuranceAmount, setInsuranceAmount] = React.useState(0);
  const [insuranceProviderName, setInsuranceProviderName] = React.useState("");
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

  React.useEffect(() => {
    if (!bill) return;
    if (insuranceAmount <= 0) {
      setInsuranceProviderName("");
      return;
    }
    if (bill.patient_insurances.length === 1 && !insuranceProviderName) {
      setInsuranceProviderName(bill.patient_insurances[0].provider_name);
    }
  }, [bill, insuranceAmount, insuranceProviderName]);

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ["visits", "bill", visitId] });
    queryClient.invalidateQueries({ queryKey: ["visits"] });
    queryClient.invalidateQueries({ queryKey: ["invoices"] });
    queryClient.invalidateQueries({ queryKey: ["patients"] });
    queryClient.invalidateQueries({ queryKey: ["appointments"] });
  };

  const issueMutation = useMutation({
    mutationFn: () => {
      const matchedPolicy =
        insuranceAmount > 0
          ? bill?.patient_insurances.find((i) => i.provider_name === insuranceProviderName.trim())
          : undefined;
      return clinicalApi.issueVisitBill(visitId, {
        discount_amount: discountAmount,
        discount_reason: discountAmount > 0 ? discountReason.trim() : null,
        insurance_amount: insuranceAmount,
        insurance_provider_name: insuranceAmount > 0 ? insuranceProviderName.trim() : null,
        insurance_provider_id: matchedPolicy ? matchedPolicy.provider_id : null,
        patient_insurance_id: matchedPolicy ? matchedPolicy.id : null,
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

  const previewCalc = calculateInvoiceTotals({
    items: bill.preview_lines.map((l) => ({ quantity: l.quantity, unit_price: l.unit_price })),
    discountAmount,
    insuranceAmount,
  });

  const overDiscountLimit = requiresDiscountApproval(
    discountAmount,
    bill.discount_approval_limit,
    user?.role
  );
  const discountExceedsSubtotal = discountAmount > previewSubtotal;
  const insuranceExceedsRemaining =
    insuranceAmount > Math.max(0, previewSubtotal - discountAmount);
  const missingDiscountReason = discountAmount > 0 && discountReason.trim().length === 0;
  const missingInsuranceProvider =
    insuranceAmount > 0 && insuranceProviderName.trim().length === 0;

  const canSubmitIssue =
    !issueMutation.isPending &&
    !overDiscountLimit &&
    !discountExceedsSubtotal &&
    !insuranceExceedsRemaining &&
    !missingDiscountReason &&
    !missingInsuranceProvider;

  const canHandleMedicines =
    visit.status === "awaiting_medicine" ||
    (visit.status === "awaiting_payment" && visit.medicine_released_early);
  const pendingMedicines = bill.medicines.filter((m) => m.collection_status === "pending");

  const activeTreatmentTotal = isPreview ? previewCalc.total : bill.combined.treatment_total;
  const activeTreatmentBalance = isPreview ? previewCalc.total : bill.combined.treatment_balance;
  const combinedTotal = bill.combined.consultation_total + activeTreatmentTotal;
  const combinedPaid = bill.combined.consultation_paid + bill.combined.treatment_paid;
  const combinedBalance = bill.combined.consultation_balance + activeTreatmentBalance;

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
                            ? `Receptionist limit: ${formatUGX(bill.discount_approval_limit)}`
                            : "Admin unlimited"
                        }
                        error={
                          discountExceedsSubtotal
                            ? "Discount cannot exceed the subtotal."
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

                    <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
                      <FormField
                        label="Insurance portion (UGX)"
                        htmlFor="vb-insurance"
                        error={
                          insuranceExceedsRemaining
                            ? "Insurance amount cannot exceed the remaining amount after discount."
                            : undefined
                        }
                      >
                        <MoneyInput
                          id="vb-insurance"
                          value={insuranceAmount}
                          onChange={setInsuranceAmount}
                        />
                      </FormField>

                      <FormField
                        label="Insurance provider"
                        htmlFor="vb-insurer"
                        required={insuranceAmount > 0}
                        error={
                          missingInsuranceProvider
                            ? "Select or enter an insurance provider."
                            : undefined
                        }
                      >
                        {bill.patient_insurances.length > 0 ? (
                          <Select
                            disabled={insuranceAmount <= 0}
                            value={insuranceProviderName}
                            onValueChange={setInsuranceProviderName}
                          >
                            <SelectTrigger id="vb-insurer">
                              <SelectValue placeholder="Choose active insurer" />
                            </SelectTrigger>
                            <SelectContent>
                              {bill.patient_insurances.map((ins) => (
                                <SelectItem key={ins.id} value={ins.provider_name}>
                                  {ins.provider_name} ({ins.member_number})
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        ) : (
                          <Input
                            id="vb-insurer"
                            disabled={insuranceAmount <= 0}
                            value={insuranceProviderName}
                            onChange={(e) => setInsuranceProviderName(e.target.value)}
                            placeholder="Enter insurer name"
                          />
                        )}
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
                      variant={bill.preview_lines.length > 0 && previewCalc.total > 0 ? "secondary" : "primary"}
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
                    {bill.preview_lines.length > 0 && previewCalc.total > 0 ? (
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
              {(isPreview ? insuranceAmount : bill.combined.treatment_insurance) > 0 ? (
                <div className="flex items-center justify-between">
                  <span className="text-text-secondary">Insurance</span>
                  <span className="tabular-nums">
                    - {formatUGX(isPreview ? insuranceAmount : bill.combined.treatment_insurance)}
                  </span>
                </div>
              ) : null}
              <div className="flex items-center justify-between border-t border-border pt-sm font-semibold">
                <span>Combined total</span>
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
