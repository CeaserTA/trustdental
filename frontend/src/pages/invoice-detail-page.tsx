import * as React from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowLeft,
  Ban,
  CreditCard,
  Printer,
  RotateCcw,
} from "lucide-react";
import { billingApi, type InvoiceStatus, type InvoiceType, type Payment, type PaymentMethod } from "@/api";
import { InsuranceVisitFormCard } from "@/components/billing/insurance-visit-form-card";
import { RecordPaymentModal } from "@/components/billing/record-payment-modal";
import { useAuth } from "@/context/auth-context";
import { getPlainErrorMessage } from "@/lib/api-errors";
import { formatDate, formatDateTime, formatUGX } from "@/lib/formatters";
import { can } from "@/lib/permissions";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Modal, ModalContent, ModalFooter } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";

export function invoiceBadgeVariant(status: InvoiceStatus): BadgeProps["variant"] {
  if (status === "paid") return "paid";
  if (status === "partially_paid") return "pending";
  if (status === "abandoned") return "neutral";
  if (status === "void") return "overdue";
  return "scheduled";
}

export function invoiceStatusLabel(status: InvoiceStatus): string {
  const labels: Record<InvoiceStatus, string> = {
    draft: "Draft",
    issued: "Issued",
    partially_paid: "Partially paid",
    paid: "Paid",
    abandoned: "Closed: patient left",
    void: "Void",
  };
  return labels[status] ?? status;
}

export function invoiceTypeLabel(type?: InvoiceType | null): string {
  if (type === "consultation") return "Consultation";
  if (type === "treatment") return "Treatment";
  return "General";
}

const METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: "Cash",
  card: "Card (POS)",
  mobile_money: "Mobile Money",
  insurance: "Insurance",
  other: "Other",
};

export function InvoiceDetailPage() {
  const { id } = useParams<{ id: string }>();
  const invoiceId = Number(id);
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [printMode, setPrintMode] = React.useState<"a4" | "receipt">("a4");
  const [payModalOpen, setPayModalOpen] = React.useState(false);

  const [voidModalOpen, setVoidModalOpen] = React.useState(false);
  const [voidReason, setVoidReason] = React.useState("");

  const [reversingPayment, setReversingPayment] = React.useState<Payment | null>(null);
  const [reverseReason, setReverseReason] = React.useState("");

  const canTakePayment = can(user?.role, "billing.take_payment");
  const canVoidRefund = can(user?.role, "billing.void_refund");

  const invoiceQuery = useQuery({
    queryKey: ["invoices", invoiceId],
    queryFn: () => billingApi.getInvoice(invoiceId),
    enabled: Number.isFinite(invoiceId) && invoiceId > 0,
  });

  const voidMutation = useMutation({
    mutationFn: () => billingApi.voidInvoice(invoiceId, voidReason),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["invoices"] });
      queryClient.invalidateQueries({ queryKey: ["patients"] });
      toast({ variant: "info", title: "Invoice voided" });
      setVoidModalOpen(false);
      setVoidReason("");
    },
    onError: (err) => toast({ variant: "error", title: "Error", description: getPlainErrorMessage(err) }),
  });

  const reverseMutation = useMutation({
    mutationFn: () => billingApi.reversePayment(reversingPayment!.id, reverseReason),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["invoices"] });
      queryClient.invalidateQueries({ queryKey: ["patients"] });
      toast({ variant: "info", title: "Payment reversal recorded" });
      setReversingPayment(null);
      setReverseReason("");
    },
    onError: (err) => toast({ variant: "error", title: "Error", description: getPlainErrorMessage(err) }),
  });

  const triggerPrint = (mode: "a4" | "receipt") => {
    setPrintMode(mode);
    setTimeout(() => window.print(), 60);
  };

  if (invoiceQuery.isLoading) {
    return (
      <div className="rounded border border-border bg-surface p-2xl text-center font-body text-body-md text-text-secondary">
        Loading invoice...
      </div>
    );
  }

  if (invoiceQuery.isError || !invoiceQuery.data) {
    return (
      <Card>
        <CardContent className="flex flex-col items-start gap-md py-2xl">
          <div className="flex items-center gap-sm text-alert-danger-text">
            <AlertCircle className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
            <h2 className="font-title text-section-title">Invoice not found</h2>
          </div>
          <Button variant="secondary" asChild>
            <Link to="/billing">Back to billing</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  const inv = invoiceQuery.data.data;

  return (
    <div className="flex flex-col gap-xl">
      {/* Screen view (matching docs/design/screens/invoice_inv_000245/code.html) */}
      <div className={printMode === "receipt" ? "flex flex-col gap-xl print:hidden" : "flex flex-col gap-xl"}>
        <div className="print:hidden">
          <Link
            to="/billing"
            className="inline-flex items-center gap-xs font-label text-label-sm text-text-secondary hover:text-text-primary hover:underline"
          >
            <ArrowLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            <span>Back to billing</span>
          </Link>
        </div>

        {/* Invoice Header */}
        <section className="flex flex-col justify-between gap-lg rounded border border-border bg-surface p-xl md:flex-row md:items-center">
          <div className="flex flex-col gap-xs">
            <div className="flex flex-wrap items-center gap-md">
              <h2 className="font-title text-page-title tabular-nums text-text-primary">
                {inv.invoice_number}
              </h2>
              <Badge variant={invoiceBadgeVariant(inv.status)}>
                {invoiceStatusLabel(inv.status)}
              </Badge>
              <Badge variant="neutral">{invoiceTypeLabel(inv.invoice_type)}</Badge>
              {inv.visit_id ? (
                user?.role === "accountant" ? (
                  <span className="font-caption text-caption tabular-nums text-text-secondary">
                    Visit #{inv.visit_id}
                  </span>
                ) : (
                  <Link
                    to={`/visits/${inv.visit_id}/billing`}
                    className="font-label text-label-sm text-primary hover:underline"
                  >
                    Visit #{inv.visit_id} bill
                  </Link>
                )
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-lg font-body text-body-md text-text-secondary">
              <span>
                Patient:{" "}
                <Link
                  to={`/patients/${inv.patient_id}`}
                  className="font-medium text-text-primary hover:text-primary hover:underline"
                >
                  {inv.patient_name}
                </Link>{" "}
                ({inv.patient_number})
              </span>
              <span className="tabular-nums">Issued: {formatDate(inv.issued_at)}</span>
              {inv.insurance_amount > 0 ? (
                <span className="inline-flex flex-wrap items-center gap-xs">
                  <Badge variant="scheduled">
                    Insurer: {inv.insurance_snapshot?.provider_name ?? inv.insurance_provider_name ?? "Insured"}
                  </Badge>
                  {inv.insurance_snapshot?.member_number ? (
                    <span className="font-caption text-caption tabular-nums text-text-secondary">
                      Member #{inv.insurance_snapshot.member_number}
                    </span>
                  ) : null}
                  {inv.insurance_snapshot?.policy_number ? (
                    <span className="font-caption text-caption tabular-nums text-text-secondary">
                      · Policy #{inv.insurance_snapshot.policy_number}
                    </span>
                  ) : null}
                </span>
              ) : null}
            </div>
            {inv.void_reason ? (
              <p className="mt-xs font-caption text-caption text-alert-danger-text">
                Void reason: {inv.void_reason}
              </p>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-sm print:hidden">
            <Button variant="secondary" onClick={() => triggerPrint("receipt")}>
              <Printer className="h-4 w-4 text-text-secondary" strokeWidth={1.75} aria-hidden="true" />
              <span>Print receipt</span>
            </Button>
            <Button variant="secondary" onClick={() => triggerPrint("a4")}>
              <Printer className="h-4 w-4 text-text-secondary" strokeWidth={1.75} aria-hidden="true" />
              <span>Print invoice</span>
            </Button>
            {canTakePayment && inv.balance > 0 && inv.status !== "void" && inv.status !== "abandoned" ? (
              <Button
                variant="primary"
                onClick={() => setPayModalOpen(true)}
              >
                <CreditCard className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>Record payment</span>
              </Button>
            ) : null}
            {canVoidRefund && inv.status !== "void" && inv.status !== "abandoned" ? (
              <Button variant="destructive" onClick={() => setVoidModalOpen(true)}>
                <Ban className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>Void</span>
              </Button>
            ) : null}
          </div>
        </section>

        {/* Line items table + Totals block */}
        <section className="grid grid-cols-1 gap-xl lg:grid-cols-3 items-start">
          <div className="flex flex-col gap-md lg:col-span-2">
            <h3 className="font-title text-section-title text-text-primary">Line items</h3>
            <div className="overflow-x-auto rounded border border-border bg-surface">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-border bg-surface-subtle">
                    <th className="px-lg py-md font-label text-label-sm uppercase tracking-wide text-text-secondary">
                      Service
                    </th>
                    <th className="px-lg py-md font-label text-label-sm uppercase tracking-wide text-text-secondary">
                      Tooth
                    </th>
                    <th className="px-lg py-md text-right font-label text-label-sm uppercase tracking-wide text-text-secondary">
                      Qty
                    </th>
                    <th className="px-lg py-md text-right font-label text-label-sm uppercase tracking-wide text-text-secondary">
                      Unit price
                    </th>
                    <th className="px-lg py-md text-right font-label text-label-sm uppercase tracking-wide text-text-secondary">
                      Total (UGX)
                    </th>
                    {inv.insurance_amount > 0 ? (
                      <>
                        <th className="px-lg py-md text-right font-label text-label-sm uppercase tracking-wide text-text-secondary">
                          Insurer
                        </th>
                        <th className="px-lg py-md text-right font-label text-label-sm uppercase tracking-wide text-text-secondary">
                          Patient
                        </th>
                      </>
                    ) : null}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {inv.items.map((item) => (
                    <tr key={item.id}>
                      <td className="px-lg py-md font-body text-body-medium text-text-primary">
                        <span>{item.description}</span>
                        {inv.insurance_amount > 0 && item.coverage_status === "excluded" ? (
                          <Badge variant="overdue" className="ml-xs">Excluded</Badge>
                        ) : null}
                      </td>
                      <td className="px-lg py-md font-body text-body-md tabular-nums text-text-secondary">
                        {item.tooth_number || "—"}
                      </td>
                      <td className="px-lg py-md text-right font-body text-body-md tabular-nums text-text-primary">
                        {item.quantity}
                      </td>
                      <td className="px-lg py-md text-right font-body text-body-md tabular-nums text-text-secondary">
                        {formatUGX(item.unit_price)}
                      </td>
                      <td className="px-lg py-md text-right font-body text-body-medium tabular-nums text-text-primary">
                        {formatUGX(item.line_total)}
                      </td>
                      {inv.insurance_amount > 0 ? (
                        <>
                          <td className="px-lg py-md text-right font-body text-body-md tabular-nums text-text-primary">
                            {formatUGX(item.insurer_amount ?? 0)}
                          </td>
                          <td className="px-lg py-md text-right font-body text-body-medium tabular-nums text-text-primary">
                            {formatUGX(item.patient_amount ?? item.line_total)}
                          </td>
                        </>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex flex-col gap-md lg:col-span-1">
            <h3 className="font-title text-section-title text-text-primary">Summary</h3>
            <article className="flex flex-col gap-md rounded border border-border bg-surface p-xl">
              <div className="flex items-center justify-between">
                <span className="font-body text-body-md text-text-secondary">Subtotal</span>
                <span className="font-body text-body-medium tabular-nums text-text-primary">
                  {formatUGX(inv.subtotal)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="font-body text-body-md text-text-secondary">
                  Insurer share
                </span>
                <span className="font-body text-body-medium tabular-nums text-primary">
                  - {formatUGX(inv.insurance_amount)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="font-body text-body-md text-text-secondary">Discount</span>
                <span className="font-body text-body-medium tabular-nums text-text-primary">
                  - {formatUGX(inv.discount_amount)}
                </span>
              </div>
              <div className="flex items-center justify-between border-t border-border pt-md">
                <span className="font-body text-body-semibold text-text-primary">Patient pays</span>
                <span className="font-body text-body-semibold tabular-nums text-text-primary">
                  {formatUGX(inv.total)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="font-body text-body-md text-text-secondary">Paid to date</span>
                <span className="font-body text-body-medium tabular-nums text-status-paid-text">
                  {formatUGX(inv.amount_paid)}
                </span>
              </div>
              <div className="flex items-center justify-between border-t border-border pt-md">
                <span className="font-title text-card-title text-text-primary">Balance due</span>
                <span
                  className={
                    inv.balance > 0
                      ? "font-metric text-metric-value tabular-nums text-status-overdue-text"
                      : "font-metric text-metric-value tabular-nums text-status-paid-text"
                  }
                >
                  {formatUGX(inv.balance)}
                </span>
              </div>
            </article>
          </div>
        </section>

        {/* Insurance Visit Form Section (for insured visits) */}
        {inv.visit_id && inv.insurance_amount > 0 ? (
          <div className="print:hidden">
            <InsuranceVisitFormCard visitId={inv.visit_id} patientName={inv.patient_name} />
          </div>
        ) : null}

        {/* Payment history table */}
        <section className="flex flex-col gap-md">
          <h3 className="font-title text-section-title text-text-primary">Payment history</h3>
          <div className="overflow-x-auto rounded border border-border bg-surface">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-border bg-surface-subtle">
                  <th className="px-lg py-md font-label text-label-sm uppercase tracking-wide text-text-secondary">
                    Receipt No.
                  </th>
                  <th className="px-lg py-md font-label text-label-sm uppercase tracking-wide text-text-secondary">
                    Date
                  </th>
                  <th className="px-lg py-md font-label text-label-sm uppercase tracking-wide text-text-secondary">
                    Method &amp; Reference
                  </th>
                  <th className="px-lg py-md font-label text-label-sm uppercase tracking-wide text-text-secondary">
                    Received by
                  </th>
                  <th className="px-lg py-md text-right font-label text-label-sm uppercase tracking-wide text-text-secondary">
                    Amount (UGX)
                  </th>
                  {canVoidRefund ? (
                    <th className="px-lg py-md text-right font-label text-label-sm uppercase tracking-wide text-text-secondary print:hidden">
                      Action
                    </th>
                  ) : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {inv.payments.length === 0 ? (
                  <tr>
                    <td
                      colSpan={canVoidRefund ? 6 : 5}
                      className="px-lg py-lg text-center font-body text-body-md text-text-secondary"
                    >
                      No payments recorded yet.
                    </td>
                  </tr>
                ) : (
                  inv.payments.map((pay) => (
                    <tr key={pay.id}>
                      <td className="px-lg py-md font-body text-body-medium tabular-nums text-text-primary">
                        {pay.receipt_number}
                      </td>
                      <td className="px-lg py-md font-body text-body-md tabular-nums text-text-secondary">
                        {formatDateTime(pay.paid_at)}
                      </td>
                      <td className="px-lg py-md font-body text-body-md text-text-primary">
                        {METHOD_LABELS[pay.method]}
                        {pay.reference ? ` (${pay.reference})` : ""}
                      </td>
                      <td className="px-lg py-md font-body text-body-md text-text-secondary">
                        {pay.received_by_name}
                      </td>
                      <td
                        className={
                          pay.amount < 0
                            ? "px-lg py-md text-right font-body text-body-medium tabular-nums text-status-overdue-text"
                            : "px-lg py-md text-right font-body text-body-medium tabular-nums text-status-paid-text"
                        }
                      >
                        {formatUGX(pay.amount)}
                      </td>
                      {canVoidRefund ? (
                        <td className="px-lg py-md text-right print:hidden">
                          {pay.amount > 0 ? (
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => setReversingPayment(pay)}
                            >
                              <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                              <span>Reverse</span>
                            </Button>
                          ) : (
                            <span className="font-caption text-caption text-text-muted">Reversal</span>
                          )}
                        </td>
                      ) : null}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Narrow 80mm Receipt Print View */}
      {printMode === "receipt" ? (
        <section className="hidden print:block mx-auto w-[300px] text-text-primary">
          <div className="border-b border-border pb-sm text-center">
            <h1 className="font-title text-card-title">Trust Dental Clinic</h1>
            <p className="font-caption text-caption">Mbarara, Uganda · +256 772 200 100</p>
            <p className="mt-xs font-label text-label-sm">PAYMENT RECEIPT</p>
          </div>
          <div className="my-sm flex flex-col gap-xs font-caption text-caption">
            <div className="flex justify-between">
              <span>Invoice:</span>
              <span className="tabular-nums">{inv.invoice_number}</span>
            </div>
            <div className="flex justify-between">
              <span>Patient:</span>
              <span>{inv.patient_name}</span>
            </div>
            {inv.insurance_amount > 0 ? (
              <div className="flex justify-between">
                <span>
                  Insurer ({inv.insurance_snapshot?.provider_name ?? inv.insurance_provider_name ?? "Covered"}):
                </span>
                <span className="tabular-nums">{formatUGX(inv.insurance_amount)}</span>
              </div>
            ) : null}
            <div className="flex justify-between">
              <span>Patient total:</span>
              <span className="tabular-nums">{formatUGX(inv.total)}</span>
            </div>
            <div className="flex justify-between">
              <span>Paid to date:</span>
              <span className="tabular-nums">{formatUGX(inv.amount_paid)}</span>
            </div>
            <div className="flex justify-between border-t border-border pt-xs font-body text-body-semibold">
              <span>Balance due:</span>
              <span className="tabular-nums">{formatUGX(inv.balance)}</span>
            </div>
          </div>
          <p className="mt-md border-t border-border pt-sm text-center font-caption text-caption">
            Thank you for trusting Trust Dental Clinic.
          </p>
        </section>
      ) : null}

      {/* Record Payment Modal */}
      <RecordPaymentModal
        open={payModalOpen}
        onOpenChange={setPayModalOpen}
        invoiceId={inv.id}
        invoiceNumber={inv.invoice_number}
        patientName={inv.patient_name}
        balance={inv.balance}
        defaultMethod="mobile_money"
      />

      {/* Void Invoice Modal */}
      <Modal open={voidModalOpen} onOpenChange={setVoidModalOpen}>
        <ModalContent
          title={`Void ${inv.invoice_number}?`}
          description="Voiding marks the invoice invalid and releases any linked treatment plan items. A reason is required for the audit log."
        >
          <FormField label="Reason for voiding" htmlFor="vi-reason" required>
            <Input
              id="vi-reason"
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              placeholder="e.g. Duplicate invoice issued in error"
            />
          </FormField>
          <ModalFooter>
            <Button variant="secondary" onClick={() => setVoidModalOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={!voidReason.trim() || voidMutation.isPending}
              onClick={() => voidMutation.mutate()}
            >
              Void invoice
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      {/* Reverse Payment Modal */}
      <Modal open={Boolean(reversingPayment)} onOpenChange={(o) => !o && setReversingPayment(null)}>
        <ModalContent
          title={`Reverse ${reversingPayment?.receipt_number ?? "payment"}?`}
          description={`Payments are never deleted. A negative reversal entry of - ${formatUGX(reversingPayment?.amount ?? 0)} will be recorded.`}
        >
          <FormField label="Reason for reversal" htmlFor="rev-reason" required>
            <Input
              id="rev-reason"
              value={reverseReason}
              onChange={(e) => setReverseReason(e.target.value)}
              placeholder="e.g. Entered wrong mobile money amount"
            />
          </FormField>
          <ModalFooter>
            <Button variant="secondary" onClick={() => setReversingPayment(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={!reverseReason.trim() || reverseMutation.isPending}
              onClick={() => reverseMutation.mutate()}
            >
              Record reversal
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </div>
  );
}
