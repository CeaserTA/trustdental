import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Plus, Trash2 } from "lucide-react";
import { billingApi, clinicalApi, patientsApi, type Invoice } from "@/api";
import { useAuth } from "@/context/auth-context";
import { getPlainErrorMessage } from "@/lib/api-errors";
import { calculateInvoiceTotals, requiresDiscountApproval } from "@/lib/billing-math";
import { formatUGX } from "@/lib/formatters";
import { Button } from "@/components/ui/button";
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
import { useToast } from "@/components/ui/toast";

interface DraftLine {
  key: string;
  service_id: number | null;
  treatment_plan_item_id: number | null;
  description: string;
  tooth_number: string;
  quantity: number;
  unit_price: number;
}

export interface CreateInvoiceModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  lockedPatient?: { id: number; full_name: string; patient_number: string } | null;
  onCreated?: (invoice: Invoice) => void;
}

export function CreateInvoiceModal({
  open,
  onOpenChange,
  lockedPatient,
  onCreated,
}: CreateInvoiceModalProps) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [patientId, setPatientId] = React.useState<number>(lockedPatient?.id ?? 0);
  const [dueDate, setDueDate] = React.useState("2026-12-22");
  const [lines, setLines] = React.useState<DraftLine[]>([]);
  const [discountAmount, setDiscountAmount] = React.useState(0);
  const [discountReason, setDiscountReason] = React.useState("");
  const [insuranceAmount, setInsuranceAmount] = React.useState(0);
  const [serverError, setServerError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  React.useEffect(() => {
    if (open) {
      setPatientId(lockedPatient?.id ?? 0);
      setLines([]);
      setDiscountAmount(0);
      setDiscountReason("");
      setInsuranceAmount(0);
      setServerError(null);
    }
  }, [open, lockedPatient]);

  const patientsQuery = useQuery({
    queryKey: ["patients", "picker"],
    queryFn: () => patientsApi.list({ per_page: 100 }),
    enabled: open && !lockedPatient,
  });

  const servicesQuery = useQuery({
    queryKey: ["services"],
    queryFn: () => clinicalApi.listServices(),
    enabled: open,
  });

  const plansQuery = useQuery({
    queryKey: ["clinical", "plans", patientId],
    queryFn: () => clinicalApi.listTreatmentPlans(patientId),
    enabled: open && patientId > 0 && user?.role !== "accountant",
  });

  const unbilledPlanItems = React.useMemo(() => {
    const plans = plansQuery.data?.data ?? [];
    return plans.flatMap((p) =>
      p.items.filter((i) => i.status === "completed" && !i.billed_invoice_id && i.unit_price !== undefined)
    );
  }, [plansQuery.data]);

  const addServiceLine = (serviceId: string) => {
    const svc = (servicesQuery.data?.data ?? []).find((s) => String(s.id) === serviceId);
    const unitPrice = svc?.default_price;
    if (!svc || unitPrice === undefined) return;
    setLines((prev) => [
      ...prev,
      {
        key: `${Date.now()}-${Math.random()}`,
        service_id: svc.id,
        treatment_plan_item_id: null,
        description: svc.name,
        tooth_number: "",
        quantity: 1,
        unit_price: unitPrice,
      },
    ]);
  };

  const addUnbilledPlanItem = (itemId: number) => {
    const item = unbilledPlanItems.find((i) => i.id === itemId);
    const unitPrice = item?.unit_price;
    if (!item || unitPrice === undefined || lines.some((l) => l.treatment_plan_item_id === item.id)) return;
    setLines((prev) => [
      ...prev,
      {
        key: `tpi-${item.id}`,
        service_id: item.service_id,
        treatment_plan_item_id: item.id,
        description: item.description,
        tooth_number: item.tooth_number ?? "",
        quantity: item.quantity,
        unit_price: unitPrice,
      },
    ]);
  };

  const totals = calculateInvoiceTotals({
    items: lines,
    discountAmount,
    insuranceAmount,
    amountPaid: 0,
  });

  const needsApproval = requiresDiscountApproval(discountAmount, 50000, user?.role);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setServerError(null);
    if (!patientId) {
      setServerError("Select a patient.");
      return;
    }
    if (lines.length === 0) {
      setServerError("Add at least one billable line item.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await billingApi.createInvoice({
        patient_id: patientId,
        due_date: dueDate,
        discount_amount: discountAmount,
        discount_reason: discountReason || null,
        insurance_amount: insuranceAmount,
        items: lines.map((l) => ({
          service_id: l.service_id,
          treatment_plan_item_id: l.treatment_plan_item_id,
          description: l.description,
          tooth_number: l.tooth_number || null,
          quantity: l.quantity,
          unit_price: l.unit_price,
        })),
      });
      queryClient.invalidateQueries({ queryKey: ["invoices"] });
      queryClient.invalidateQueries({ queryKey: ["patients"] });
      queryClient.invalidateQueries({ queryKey: ["clinical", "plans"] });
      toast({
        variant: "success",
        title: `Invoice ${res.data.invoice_number} created`,
        description: `Patient total: ${formatUGX(res.data.total)}`,
      });
      onOpenChange(false);
      onCreated?.(res.data);
    } catch (err) {
      setServerError(getPlainErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const services = (servicesQuery.data?.data ?? []).filter((s) => s.is_active);

  return (
    <Modal open={open} onOpenChange={onOpenChange}>
      <ModalContent
        title="Create invoice"
        description="Add completed treatment plan items or services from the clinic price list."
        className="max-h-[90vh] max-w-2xl overflow-y-auto"
      >
        {serverError ? (
          <div
            role="alert"
            className="mb-md rounded border border-alert-danger-border bg-alert-danger-bg px-md py-sm font-body text-body-md text-alert-danger-text"
          >
            {serverError}
          </div>
        ) : null}

        <form onSubmit={handleSubmit} className="flex flex-col gap-md">
          <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
            <FormField label="Patient" htmlFor="ci-patient" required>
              {lockedPatient ? (
                <Input
                  id="ci-patient"
                  value={`${lockedPatient.full_name} (${lockedPatient.patient_number})`}
                  disabled
                />
              ) : (
                <Select
                  value={patientId ? String(patientId) : ""}
                  onValueChange={(v) => setPatientId(Number(v))}
                >
                  <SelectTrigger id="ci-patient">
                    <SelectValue placeholder="Select patient" />
                  </SelectTrigger>
                  <SelectContent>
                    {(patientsQuery.data?.data ?? []).map((p) => (
                      <SelectItem key={p.id} value={String(p.id)}>
                        {p.full_name} ({p.patient_number})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </FormField>

            <FormField label="Due date" htmlFor="ci-due" required>
              <DatePicker id="ci-due" value={dueDate} onChange={setDueDate} />
            </FormField>
          </div>

          {/* Unbilled completed plan items */}
          {unbilledPlanItems.length > 0 ? (
            <div className="rounded border border-primary-tint-border bg-primary-tint p-md">
              <p className="mb-xs font-label text-label-sm text-primary-tint-text">
                Completed unbilled treatment plan items
              </p>
              <div className="flex flex-wrap gap-xs">
                {unbilledPlanItems.map((item) => {
                  const added = lines.some((l) => l.treatment_plan_item_id === item.id);
                  return (
                    <Button
                      key={item.id}
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={added}
                      onClick={() => addUnbilledPlanItem(item.id)}
                    >
                      <Plus className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                      <span>
                        {item.description} ({formatUGX(item.quantity * (item.unit_price ?? 0))})
                      </span>
                    </Button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {/* Add from service catalog */}
          <FormField label="Add service line" htmlFor="ci-add-svc">
            <Select value="" onValueChange={addServiceLine}>
              <SelectTrigger id="ci-add-svc">
                <SelectValue placeholder="Pick a service from the UGX price list..." />
              </SelectTrigger>
              <SelectContent>
                {services.map((s) => (
                  <SelectItem key={s.id} value={String(s.id)}>
                    {s.name} — {formatUGX(s.default_price ?? 0)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>

          {/* Line items list */}
          {lines.length > 0 ? (
            <div className="flex flex-col gap-xs rounded border border-border p-md">
              {lines.map((line) => (
                <div
                  key={line.key}
                  className="grid grid-cols-1 gap-sm border-b border-border pb-sm last:border-b-0 last:pb-0 sm:grid-cols-[1fr_72px_72px_120px_36px] sm:items-center"
                >
                  <Input
                    value={line.description}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l) =>
                          l.key === line.key ? { ...l, description: e.target.value } : l
                        )
                      )
                    }
                    aria-label="Description"
                  />
                  <Input
                    value={line.tooth_number}
                    placeholder="Tooth"
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l) =>
                          l.key === line.key ? { ...l, tooth_number: e.target.value } : l
                        )
                      )
                    }
                    aria-label="Tooth"
                  />
                  <Input
                    type="number"
                    min={1}
                    value={line.quantity}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l) =>
                          l.key === line.key
                            ? { ...l, quantity: Math.max(1, Number(e.target.value) || 1) }
                            : l
                        )
                      )
                    }
                    aria-label="Quantity"
                  />
                  <MoneyInput
                    value={line.unit_price}
                    onChange={(val) =>
                      setLines((prev) =>
                        prev.map((l) => (l.key === line.key ? { ...l, unit_price: val } : l))
                      )
                    }
                    aria-label="Unit price"
                  />
                  <button
                    type="button"
                    aria-label="Remove line"
                    onClick={() => setLines((prev) => prev.filter((l) => l.key !== line.key))}
                    className="inline-flex h-10 w-9 items-center justify-center rounded border border-alert-danger-border bg-alert-danger-bg text-alert-danger-text hover:bg-status-overdue-bg"
                  >
                    <Trash2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
            <FormField label="Discount (UGX)" htmlFor="ci-disc">
              <MoneyInput id="ci-disc" value={discountAmount} onChange={setDiscountAmount} />
            </FormField>

            <FormField label="Insurance portion (UGX)" htmlFor="ci-ins">
              <MoneyInput id="ci-ins" value={insuranceAmount} onChange={setInsuranceAmount} />
            </FormField>
          </div>

          {discountAmount > 0 ? (
            <FormField label="Discount reason" htmlFor="ci-disc-reason" required>
              <Input
                id="ci-disc-reason"
                value={discountReason}
                onChange={(e) => setDiscountReason(e.target.value)}
                placeholder="e.g. Returning family discount"
              />
            </FormField>
          ) : null}

          {needsApproval ? (
            <div className="flex items-center gap-sm rounded border border-status-pending-border bg-status-pending-bg px-md py-sm font-caption text-caption text-status-pending-text">
              <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>
                Discounts above UGX 50,000 require Admin or Accountant approval.
              </span>
            </div>
          ) : null}

          {/* Totals preview */}
          <div className="flex flex-col gap-xs rounded border border-border bg-background p-md">
            <div className="flex justify-between font-body text-body-md text-text-secondary">
              <span>Subtotal</span>
              <span className="tabular-nums text-text-primary">{formatUGX(totals.subtotal)}</span>
            </div>
            <div className="flex justify-between font-body text-body-md text-text-secondary">
              <span>Discount</span>
              <span className="tabular-nums text-text-primary">
                - {formatUGX(totals.discount_amount)}
              </span>
            </div>
            <div className="flex justify-between font-body text-body-md text-text-secondary">
              <span>Insurance portion</span>
              <span className="tabular-nums text-text-primary">
                - {formatUGX(totals.insurance_amount)}
              </span>
            </div>
            <div className="flex justify-between border-t border-border pt-xs font-body text-body-semibold text-text-primary">
              <span>Patient total</span>
              <span className="tabular-nums">{formatUGX(totals.total)}</span>
            </div>
          </div>

          <ModalFooter>
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting || lines.length === 0}>
              {submitting ? "Creating..." : "Create invoice"}
            </Button>
          </ModalFooter>
        </form>
      </ModalContent>
    </Modal>
  );
}
