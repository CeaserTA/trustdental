import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Plus, Trash2 } from "lucide-react";
import { billingApi, clinicalApi, patientsApi, settingsApi, type Invoice } from "@/api";
import { useAuth } from "@/context/auth-context";
import { getPlainErrorMessage } from "@/lib/api-errors";
import {
  calculateInvoiceTotals,
  defaultInvoiceDueDate,
  deriveInvoiceVisitId,
  requiresDiscountApproval,
} from "@/lib/billing-math";
import { formatUGX } from "@/lib/formatters";
import { insuranceKeys } from "@/lib/insurance-keys";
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
  visit_id?: number | null;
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

  const settingsQuery = useQuery({
    queryKey: ["settings"],
    queryFn: () => settingsApi.get(),
    enabled: open,
  });

  const invoiceDueDays = settingsQuery.data?.data?.invoice_due_days ?? 14;
  const discountApprovalLimit = settingsQuery.data?.data?.discount_approval_limit ?? 50000;

  const [patientId, setPatientId] = React.useState<number>(lockedPatient?.id ?? 0);
  const [dueDate, setDueDate] = React.useState(() => defaultInvoiceDueDate(invoiceDueDays));
  const [dueDateTouched, setDueDateTouched] = React.useState(false);
  const [lines, setLines] = React.useState<DraftLine[]>([]);
  const [discountAmount, setDiscountAmount] = React.useState(0);
  const [discountReason, setDiscountReason] = React.useState("");
  const [applyInsurance, setApplyInsurance] = React.useState(false);
  const [selectedPolicyId, setSelectedPolicyId] = React.useState<string>("");
  const [manualMode, setManualMode] = React.useState(false);
  const [insuranceAmount, setInsuranceAmount] = React.useState(0);
  const [insuranceProviderName, setInsuranceProviderName] = React.useState("");
  const [manualReason, setManualReason] = React.useState("");
  const [serverError, setServerError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const canManualOverride = user?.role === "admin" || user?.role === "accountant";

  React.useEffect(() => {
    if (open) {
      setPatientId(lockedPatient?.id ?? 0);
      setDueDate(defaultInvoiceDueDate(invoiceDueDays));
      setDueDateTouched(false);
      setLines([]);
      setDiscountAmount(0);
      setDiscountReason("");
      setApplyInsurance(false);
      setSelectedPolicyId("");
      setManualMode(false);
      setInsuranceAmount(0);
      setInsuranceProviderName("");
      setManualReason("");
      setServerError(null);
    }
  }, [open, lockedPatient]);

  React.useEffect(() => {
    if (open && !dueDateTouched && settingsQuery.data?.data) {
      setDueDate(defaultInvoiceDueDate(settingsQuery.data.data.invoice_due_days ?? 14));
    }
  }, [open, dueDateTouched, settingsQuery.data]);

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

  const patientInsurancesQuery = useQuery({
    queryKey: insuranceKeys.patientPolicies(patientId),
    queryFn: () => billingApi.listPatientInsurances(patientId),
    enabled: open && patientId > 0,
  });

  const eligiblePatientInsurances = React.useMemo(
    () => (patientInsurancesQuery.data?.data ?? []).filter((ins) => ins.eligibility?.eligible),
    [patientInsurancesQuery.data]
  );

  React.useEffect(() => {
    if (!applyInsurance) return;
    if (eligiblePatientInsurances.length === 1 && !selectedPolicyId) {
      setSelectedPolicyId(String(eligiblePatientInsurances[0].id));
    }
  }, [applyInsurance, eligiblePatientInsurances, selectedPolicyId]);

  const coveragePreviewQuery = useQuery({
    queryKey: [
      "invoices",
      "preview-coverage",
      patientId,
      applyInsurance && !manualMode ? selectedPolicyId : null,
      discountAmount,
      lines.map((l) => `${l.service_id ?? "x"}-${l.quantity}-${l.unit_price}`).join("|"),
    ],
    queryFn: () =>
      billingApi.previewInvoiceCoverage({
        patient_id: patientId,
        patient_insurance_id:
          applyInsurance && !manualMode && selectedPolicyId ? Number(selectedPolicyId) : null,
        discount_amount: discountAmount,
        items: lines.map((l) => ({
          service_id: l.service_id,
          description: l.description || "Service",
          quantity: l.quantity,
          unit_price: l.unit_price,
        })),
      }),
    enabled: open && patientId > 0 && lines.length > 0 && applyInsurance && !manualMode && Boolean(selectedPolicyId),
    retry: false,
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
        visit_id: item.visit_id ?? null,
        description: item.description,
        tooth_number: item.tooth_number ?? "",
        quantity: item.quantity,
        unit_price: unitPrice,
      },
    ]);
  };

  const previewData = coveragePreviewQuery.data?.data ?? null;
  const fallbackTotals = calculateInvoiceTotals({
    items: lines,
    discountAmount,
    insuranceAmount: manualMode ? insuranceAmount : 0,
    amountPaid: 0,
  });
  const totals =
    applyInsurance && !manualMode && previewData
      ? {
          subtotal: previewData.subtotal,
          discount_amount: previewData.discount_amount,
          insurance_amount: previewData.insurer_total,
          total: previewData.patient_total,
        }
      : fallbackTotals;

  const needsApproval = requiresDiscountApproval(discountAmount, discountApprovalLimit, user?.role);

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
    if (manualMode && canManualOverride) {
      if (insuranceAmount > 0 && !insuranceProviderName.trim()) {
        setServerError("Enter an insurance provider name for the manual insurer share.");
        return;
      }
      if (insuranceAmount > 0 && manualReason.trim().length < 3) {
        setServerError("Enter a reason (at least 3 characters) for the manual insurer share.");
        return;
      }
    } else if (applyInsurance && !selectedPolicyId) {
      setServerError("Select an eligible insurance policy.");
      return;
    }

    const matchedManualPolicy = manualMode
      ? eligiblePatientInsurances.find((i) => i.provider_name === insuranceProviderName.trim())
      : undefined;

    setSubmitting(true);
    try {
      const derivedVisitId = deriveInvoiceVisitId(lines);
      const res = await billingApi.createInvoice({
        patient_id: patientId,
        visit_id: derivedVisitId,
        due_date: dueDate,
        discount_amount: discountAmount,
        discount_reason: discountReason || null,
        apply_insurance: !manualMode && applyInsurance,
        insurance_mode: manualMode && canManualOverride ? "manual" : undefined,
        manual_reason: manualMode && canManualOverride ? manualReason.trim() || null : null,
        insurance_amount: manualMode && canManualOverride ? insuranceAmount : undefined,
        insurance_provider_name:
          manualMode && canManualOverride && insuranceAmount > 0
            ? insuranceProviderName.trim() || null
            : null,
        insurance_provider_id: matchedManualPolicy ? matchedManualPolicy.insurance_provider_id : null,
        patient_insurance_id:
          !manualMode && applyInsurance && selectedPolicyId
            ? Number(selectedPolicyId)
            : matchedManualPolicy
              ? matchedManualPolicy.id
              : null,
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
              <DatePicker
                id="ci-due"
                value={dueDate}
                onChange={(v) => {
                  setDueDate(v);
                  setDueDateTouched(true);
                }}
              />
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

          {/* Insurance section (CoverageCalculator policy select + Apply switch; Admin/Accountant manual override) */}
          <div className="flex flex-col gap-sm rounded border border-border bg-surface-subtle/40 p-md">
            <div className="flex flex-wrap items-center justify-between gap-sm">
              <label className="inline-flex cursor-pointer items-center gap-xs font-body text-body-medium text-text-primary">
                <input
                  type="checkbox"
                  role="switch"
                  checked={applyInsurance && !manualMode}
                  disabled={manualMode || eligiblePatientInsurances.length === 0}
                  onChange={(e) => {
                    setApplyInsurance(e.target.checked);
                    if (e.target.checked && eligiblePatientInsurances.length === 1) {
                      setSelectedPolicyId(String(eligiblePatientInsurances[0].id));
                    }
                  }}
                />
                <span>Apply insurance</span>
              </label>

              {canManualOverride ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    const next = !manualMode;
                    setManualMode(next);
                    if (next) {
                      setApplyInsurance(false);
                    } else {
                      setInsuranceAmount(0);
                      setManualReason("");
                    }
                  }}
                >
                  <span>{manualMode ? "Use policy rules" : "Adjust insurer share manually"}</span>
                </Button>
              ) : null}
            </div>

            {!manualMode ? (
              eligiblePatientInsurances.length > 0 ? (
                applyInsurance ? (
                  <FormField label="Eligible policy" htmlFor="ci-policy" required>
                    <Select value={selectedPolicyId} onValueChange={setSelectedPolicyId}>
                      <SelectTrigger id="ci-policy">
                        <SelectValue placeholder="Choose verified policy" />
                      </SelectTrigger>
                      <SelectContent>
                        {eligiblePatientInsurances.map((ins) => (
                          <SelectItem key={ins.id} value={String(ins.id)}>
                            {ins.provider_name} · #{ins.member_number}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </FormField>
                ) : null
              ) : patientId > 0 ? (
                <p className="font-caption text-caption text-text-secondary">
                  No verified, eligible insurance policy on file for this patient.
                </p>
              ) : null
            ) : (
              <div className="flex flex-col gap-sm">
                <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
                  <FormField label="Manual insurer share (UGX)" htmlFor="ci-ins">
                    <MoneyInput id="ci-ins" value={insuranceAmount} onChange={setInsuranceAmount} />
                  </FormField>
                  <FormField label="Insurance provider" htmlFor="ci-ins-provider" required={insuranceAmount > 0}>
                    <Input
                      id="ci-ins-provider"
                      value={insuranceProviderName}
                      onChange={(e) => setInsuranceProviderName(e.target.value)}
                      placeholder="Enter insurance provider name"
                    />
                  </FormField>
                </div>
                <FormField label="Reason for manual adjustment" htmlFor="ci-manual-reason" required={insuranceAmount > 0}>
                  <Input
                    id="ci-manual-reason"
                    value={manualReason}
                    onChange={(e) => setManualReason(e.target.value)}
                    placeholder="Required for audit log"
                  />
                </FormField>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
            <FormField label="Discount on patient share (UGX)" htmlFor="ci-disc">
              <MoneyInput id="ci-disc" value={discountAmount} onChange={setDiscountAmount} />
            </FormField>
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
          </div>

          {needsApproval ? (
            <div className="flex items-center gap-sm rounded border border-status-pending-border bg-status-pending-bg px-md py-sm font-caption text-caption text-status-pending-text">
              <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>
                Discounts above {formatUGX(discountApprovalLimit)} require Admin or Accountant approval.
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
