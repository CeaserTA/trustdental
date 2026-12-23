import * as React from "react";
import { Link } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ExternalLink, Printer } from "lucide-react";
import { billingApi, type Invoice, type Payment, type PaymentMethod } from "@/api";
import { getPlainErrorMessage } from "@/lib/api-errors";
import { formatUGX } from "@/lib/formatters";
import { Button } from "@/components/ui/button";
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
import { useToast } from "@/components/ui/toast";

const ALL_METHOD_OPTIONS: Array<{ value: PaymentMethod; label: string }> = [
  { value: "cash", label: "Cash" },
  { value: "mobile_money", label: "Mobile Money (MTN / Airtel)" },
  { value: "card", label: "Card (POS)" },
  { value: "insurance", label: "Insurance" },
  { value: "other", label: "Other" },
];

export interface RecordPaymentModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  invoiceId: number | null;
  invoiceNumber?: string | null;
  patientName?: string | null;
  balance: number;
  methods?: PaymentMethod[];
  defaultMethod?: PaymentMethod;
  showReceiptStepOnSuccess?: boolean;
  onSuccess?: (result: { invoice: Invoice; payment: Payment }) => void;
}

export function RecordPaymentModal({
  open,
  onOpenChange,
  invoiceId,
  invoiceNumber,
  patientName,
  balance,
  methods = ["cash", "mobile_money", "card", "insurance", "other"],
  defaultMethod = "cash",
  showReceiptStepOnSuccess = false,
  onSuccess,
}: RecordPaymentModalProps) {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [amount, setAmount] = React.useState(balance);
  const [method, setMethod] = React.useState<PaymentMethod>(defaultMethod);
  const [reference, setReference] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [recorded, setRecorded] = React.useState<{ invoice: Invoice; payment: Payment } | null>(null);

  React.useEffect(() => {
    if (open) {
      setAmount(balance);
      setMethod(methods.includes(defaultMethod) ? defaultMethod : methods[0]);
      setReference("");
      setError(null);
      setRecorded(null);
    }
  }, [open, balance, invoiceId]);

  const methodOptions = React.useMemo(
    () => ALL_METHOD_OPTIONS.filter((opt) => methods.includes(opt.value)),
    [methods]
  );

  const paymentMutation = useMutation({
    mutationFn: () => {
      if (!invoiceId) throw new Error("Invoice not found.");
      return billingApi.recordPayment(invoiceId, {
        amount,
        method,
        reference: reference.trim() || null,
      });
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["invoices"] });
      queryClient.invalidateQueries({ queryKey: ["visits"] });
      queryClient.invalidateQueries({ queryKey: ["appointments"] });
      queryClient.invalidateQueries({ queryKey: ["patients"] });
      queryClient.invalidateQueries({ queryKey: ["waiver-requests"] });

      const methodLabel =
        ALL_METHOD_OPTIONS.find((m) => m.value === res.data.payment.method)?.label ??
        res.data.payment.method;

      toast({
        variant: "success",
        title: `Receipt ${res.data.payment.receipt_number} recorded`,
        description: `${formatUGX(res.data.payment.amount)} received via ${methodLabel}.`,
      });

      onSuccess?.(res.data);

      if (showReceiptStepOnSuccess) {
        setRecorded(res.data);
        setError(null);
      } else {
        onOpenChange(false);
      }
    },
    onError: (err) => {
      setError(getPlainErrorMessage(err));
    },
  });

  const apiBase = (import.meta.env.VITE_API_BASE_URL ?? "/api/v1").replace(/\/+$/, "");

  return (
    <Modal open={open} onOpenChange={onOpenChange}>
      <ModalContent
        title={recorded ? "Payment recorded" : "Record payment"}
        description={
          recorded
            ? `${recorded.invoice.invoice_number} · ${recorded.invoice.patient_name}`
            : `${invoiceNumber ?? "Invoice"}${patientName ? ` · ${patientName}` : ""} · Remaining balance ${formatUGX(balance)}`
        }
      >
        {recorded ? (
          <div className="flex flex-col gap-md">
            <div className="flex items-start gap-sm rounded border border-status-paid-border bg-status-paid-bg px-md py-md text-status-paid-text">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <div className="flex flex-col gap-xs">
                <span className="font-body text-body-semibold">
                  Receipt {recorded.payment.receipt_number} · {formatUGX(recorded.payment.amount)}
                </span>
                <span className="font-caption text-caption">
                  {recorded.invoice.balance === 0
                    ? recorded.invoice.invoice_type === "consultation"
                      ? "Consultation fee cleared. The patient is now waiting for the doctor."
                      : "Invoice paid in full."
                    : `Remaining balance: ${formatUGX(recorded.invoice.balance)}.`}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-sm">
              <Button variant="secondary" size="sm" asChild>
                <a
                  href={`${apiBase}/payments/${recorded.payment.id}/receipt-pdf?format=narrow`}
                  target="_blank"
                  rel="noopener"
                >
                  <Printer className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  <span>Print receipt</span>
                </a>
              </Button>
              <Button variant="secondary" size="sm" asChild>
                <Link to={`/billing/invoices/${recorded.invoice.id}`} onClick={() => onOpenChange(false)}>
                  <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  <span>View invoice</span>
                </Link>
              </Button>
            </div>

            <ModalFooter>
              <Button variant="primary" onClick={() => onOpenChange(false)}>
                Done
              </Button>
            </ModalFooter>
          </div>
        ) : (
          <>
            {error ? (
              <div
                role="alert"
                className="mb-md rounded border border-alert-danger-border bg-alert-danger-bg px-md py-sm font-body text-body-md text-alert-danger-text"
              >
                {error}
              </div>
            ) : null}
            <div className="flex flex-col gap-md">
              <FormField label="Amount received (UGX)" htmlFor="rp-amount" required>
                <MoneyInput id="rp-amount" value={amount} onChange={setAmount} />
              </FormField>
              <FormField label="Payment method" htmlFor="rp-method" required>
                <Select value={method} onValueChange={(v) => setMethod(v as PaymentMethod)}>
                  <SelectTrigger id="rp-method">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {methodOptions.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
              <FormField label="Reference / transaction ID" htmlFor="rp-ref">
                <Input
                  id="rp-ref"
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                  placeholder="e.g. MTN +256 772 123 456 or POS slip #"
                />
              </FormField>
            </div>
            <ModalFooter>
              <Button variant="secondary" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                disabled={paymentMutation.isPending || amount <= 0}
                onClick={() => paymentMutation.mutate()}
              >
                {paymentMutation.isPending ? "Saving..." : "Save payment"}
              </Button>
            </ModalFooter>
          </>
        )}
      </ModalContent>
    </Modal>
  );
}
