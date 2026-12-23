import * as React from "react";
import { AlertTriangle, Check, Pill, Plus, Search } from "lucide-react";
import type { ServiceItem, TreatmentPlan } from "@/api/types";
import { formatUGX } from "@/lib/formatters";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Modal, ModalContent, ModalFooter } from "@/components/ui/modal";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

const RECENT_SERVICES_KEY = "trust_dental_recent_services_v1";

export function readRecentServiceIds(): number[] {
  try {
    const raw = localStorage.getItem(RECENT_SERVICES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((n): n is number => typeof n === "number") : [];
  } catch {
    return [];
  }
}

export function rememberRecentServiceId(serviceId: number): void {
  try {
    const next = [serviceId, ...readRecentServiceIds().filter((id) => id !== serviceId)].slice(0, 8);
    localStorage.setItem(RECENT_SERVICES_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
}

export function detectLocalAllergyMatch(
  allergiesText: string | null | undefined,
  medicineName: string
): string | null {
  const cleanAllergies = (allergiesText ?? "").trim();
  if (!cleanAllergies || /^(none|nil|n\/a|no known)$/i.test(cleanAllergies)) return null;
  const stop = new Set(["and", "the", "for", "with", "acid", "oral", "dental", "rinse", "gel", "none"]);
  const allergyWords = new Set(
    (cleanAllergies.toLowerCase().match(/[a-z]{3,}/g) ?? []).filter((w) => !stop.has(w))
  );
  const medWords = (medicineName.toLowerCase().match(/[a-z]{3,}/g) ?? []).filter((w) => !stop.has(w));
  for (const word of medWords) {
    if (allergyWords.has(word)) return word;
  }
  return null;
}

export function AddServiceDialog({
  open,
  onOpenChange,
  services,
  isPending,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  services: ServiceItem[];
  isPending: boolean;
  onSubmit: (payload: { service_id: number; quantity: number; tooth_number: string | null }) => void;
}) {
  const [search, setSearch] = React.useState("");
  const [selectedId, setSelectedId] = React.useState<number | null>(null);
  const [toothNumber, setToothNumber] = React.useState("");
  const [quantity, setQuantity] = React.useState(1);
  const [recentIds, setRecentIds] = React.useState<number[]>([]);

  React.useEffect(() => {
    if (open) {
      setSearch("");
      setSelectedId(null);
      setToothNumber("");
      setQuantity(1);
      setRecentIds(readRecentServiceIds());
    }
  }, [open]);

  const clinicalServices = React.useMemo(
    () =>
      services.filter(
        (s) => s.is_active && (s.item_type ?? "service") === "service"
      ),
    [services]
  );

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return clinicalServices;
    return clinicalServices.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.code.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q)
    );
  }, [clinicalServices, search]);

  const recentServices = React.useMemo(
    () =>
      recentIds
        .map((id) => filtered.find((s) => s.id === id))
        .filter((s): s is ServiceItem => Boolean(s)),
    [recentIds, filtered]
  );

  const groupedByCategory = React.useMemo(() => {
    const map = new Map<string, ServiceItem[]>();
    for (const s of filtered) {
      const list = map.get(s.category) ?? [];
      list.push(s);
      map.set(s.category, list);
    }
    return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [filtered]);

  const selectedService = clinicalServices.find((s) => s.id === selectedId) ?? null;

  return (
    <Modal open={open} onOpenChange={onOpenChange}>
      <ModalContent
        title="Add service performed"
        description="Search clinical services by name, code, or category. Prices are copied from the clinic price list."
      >
        <div className="flex flex-col gap-md">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-md top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <Input
              aria-label="Search services"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search clinical services..."
              className="pl-9"
            />
          </div>

          <div className="max-h-60 overflow-y-auto rounded border border-border divide-y divide-border">
            {recentServices.length > 0 && !search.trim() ? (
              <div className="p-sm">
                <p className="mb-xs px-xs font-label text-label-sm uppercase text-text-secondary">
                  Recently used
                </p>
                <div className="flex flex-col gap-xs">
                  {recentServices.map((svc) => (
                    <button
                      key={`recent-${svc.id}`}
                      type="button"
                      onClick={() => setSelectedId(svc.id)}
                      className={`flex items-center justify-between rounded px-sm py-xs text-left font-body text-body-md ${
                        selectedId === svc.id
                          ? "bg-primary-tint text-primary-tint-text font-medium"
                          : "hover:bg-surface-subtle text-text-primary"
                      }`}
                    >
                      <span>{svc.name}</span>
                      <span className="tabular-nums text-text-secondary">
                        {formatUGX(svc.default_price ?? 0)}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            {groupedByCategory.length === 0 ? (
              <p className="p-md font-body text-body-md text-text-secondary">
                No matching clinical services found.
              </p>
            ) : (
              groupedByCategory.map(([category, items]) => (
                <div key={category} className="p-sm">
                  <p className="mb-xs px-xs font-label text-label-sm uppercase text-text-secondary">
                    {category}
                  </p>
                  <div className="flex flex-col gap-xs">
                    {items.map((svc) => (
                      <button
                        key={svc.id}
                        type="button"
                        onClick={() => setSelectedId(svc.id)}
                        className={`flex items-center justify-between rounded px-sm py-xs text-left font-body text-body-md ${
                          selectedId === svc.id
                            ? "bg-primary-tint text-primary-tint-text font-medium"
                            : "hover:bg-surface-subtle text-text-primary"
                        }`}
                      >
                        <span className="flex items-center gap-xs">
                          {selectedId === svc.id ? (
                            <Check className="h-3.5 w-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
                          ) : null}
                          <span>{svc.name}</span>
                        </span>
                        <span className="tabular-nums text-text-secondary">
                          {formatUGX(svc.default_price ?? 0)}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
            <FormField label="Tooth number (optional FDI)" htmlFor="ws-svc-tooth" hint="11–48 or 51–85">
              <Input
                id="ws-svc-tooth"
                value={toothNumber}
                onChange={(e) => setToothNumber(e.target.value)}
                placeholder="e.g. 36"
              />
            </FormField>
            <FormField label="Quantity" htmlFor="ws-svc-qty" required>
              <Input
                id="ws-svc-qty"
                type="number"
                min={1}
                max={99}
                value={quantity}
                onChange={(e) => setQuantity(Math.max(1, Number(e.target.value) || 1))}
              />
            </FormField>
          </div>

          {selectedService ? (
            <div className="flex items-center justify-between rounded border border-border bg-surface-subtle px-md py-sm font-body text-body-md">
              <span className="text-text-secondary">Selected line total</span>
              <span className="font-semibold tabular-nums text-text-primary">
                {formatUGX((selectedService.default_price ?? 0) * quantity)}
              </span>
            </div>
          ) : null}
        </div>

        <ModalFooter>
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            disabled={!selectedId || isPending}
            onClick={() => {
              if (!selectedId) return;
              rememberRecentServiceId(selectedId);
              onSubmit({
                service_id: selectedId,
                quantity,
                tooth_number: toothNumber.trim() || null,
              });
            }}
          >
            <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            <span>{isPending ? "Adding..." : "Add service"}</span>
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}

export function AddFromPlanDialog({
  open,
  onOpenChange,
  plans,
  isPending,
  onSelectPlanItem,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  plans: TreatmentPlan[];
  isPending: boolean;
  onSelectPlanItem: (planItemId: number) => void;
}) {
  const plannedItems = React.useMemo(
    () =>
      plans
        .filter((p) => p.status !== "cancelled")
        .flatMap((plan) =>
          plan.items
            .filter((item) => item.status === "planned")
            .map((item) => ({ planTitle: plan.title, item }))
        ),
    [plans]
  );

  return (
    <Modal open={open} onOpenChange={onOpenChange}>
      <ModalContent
        title="Add from treatment plan"
        description="Mark a planned procedure as performed in this visit."
      >
        {plannedItems.length === 0 ? (
          <p className="font-body text-body-md text-text-secondary">
            This patient has no planned treatment items remaining.
          </p>
        ) : (
          <div className="max-h-72 overflow-y-auto divide-y divide-border rounded border border-border">
            {plannedItems.map(({ planTitle, item }) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-sm p-md"
              >
                <div className="flex flex-col">
                  <span className="font-body text-body-medium text-text-primary">
                    {item.description}
                    {item.tooth_number ? ` · Tooth ${item.tooth_number}` : ""}
                  </span>
                  <span className="font-caption text-caption text-text-secondary">
                    {planTitle} · Qty {item.quantity}
                    {item.unit_price !== undefined
                      ? ` · ${formatUGX(item.quantity * item.unit_price)}`
                      : ""}
                  </span>
                </div>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  disabled={isPending}
                  onClick={() => onSelectPlanItem(item.id)}
                >
                  Mark performed
                </Button>
              </div>
            ))}
          </div>
        )}
        <ModalFooter>
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}

export function AddMedicineDialog({
  open,
  onOpenChange,
  medicines,
  patientAllergies,
  isPending,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  medicines: ServiceItem[];
  patientAllergies?: string | null;
  isPending: boolean;
  onSubmit: (payload: {
    service_id: number | null;
    medicine_name: string | null;
    strength: string | null;
    unit: string | null;
    dose: string;
    frequency: string;
    duration_days: number | null;
    quantity: number;
    instructions: string | null;
    supplied_by_clinic: boolean;
    acknowledge_allergy: boolean;
  }) => void;
}) {
  const [mode, setMode] = React.useState<"catalog" | "other">("catalog");
  const [search, setSearch] = React.useState("");
  const [selectedId, setSelectedId] = React.useState<number | null>(null);
  const [freeName, setFreeName] = React.useState("");
  const [freeStrength, setFreeStrength] = React.useState("");
  const [freeUnit, setFreeUnit] = React.useState("");
  const [dose, setDose] = React.useState("");
  const [frequency, setFrequency] = React.useState("");
  const [durationDays, setDurationDays] = React.useState("");
  const [quantity, setQuantity] = React.useState(1);
  const [instructions, setInstructions] = React.useState("");
  const [suppliedByClinic, setSuppliedByClinic] = React.useState(true);
  const [allergyConfirmed, setAllergyConfirmed] = React.useState(false);

  React.useEffect(() => {
    if (open) {
      setMode("catalog");
      setSearch("");
      setSelectedId(null);
      setFreeName("");
      setFreeStrength("");
      setFreeUnit("");
      setDose("");
      setFrequency("");
      setDurationDays("");
      setQuantity(1);
      setInstructions("");
      setSuppliedByClinic(true);
      setAllergyConfirmed(false);
    }
  }, [open]);

  const activeMedicines = React.useMemo(
    () => medicines.filter((m) => m.is_active && m.item_type === "medicine"),
    [medicines]
  );

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return activeMedicines;
    return activeMedicines.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        (m.strength ?? "").toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q)
    );
  }, [activeMedicines, search]);

  const selectedMed = activeMedicines.find((m) => m.id === selectedId) ?? null;
  const activeMedName = mode === "catalog" ? selectedMed?.name ?? "" : freeName.trim();
  const allergyMatch = React.useMemo(
    () => (activeMedName ? detectLocalAllergyMatch(patientAllergies, activeMedName) : null),
    [patientAllergies, activeMedName]
  );

  React.useEffect(() => {
    setAllergyConfirmed(false);
  }, [selectedId, freeName, mode]);

  const handleSelectMedicine = (med: ServiceItem) => {
    setSelectedId(med.id);
    // Out-of-stock medicines default to supplied_by_clinic = false (dentist can still switch on)
    setSuppliedByClinic(!med.out_of_stock);
  };

  const canSubmit =
    Boolean(activeMedName) &&
    dose.trim().length > 0 &&
    frequency.trim().length > 0 &&
    quantity >= 1 &&
    (!allergyMatch || allergyConfirmed);

  return (
    <Modal open={open} onOpenChange={onOpenChange}>
      <ModalContent
        title="Add medicine to prescription"
        description="Choose a clinic medicine or enter an external medicine for the patient to buy elsewhere."
      >
        <div className="flex flex-col gap-md">
          <div className="flex items-center gap-xs" role="group" aria-label="Medicine source">
            <Button
              type="button"
              size="sm"
              variant={mode === "catalog" ? "primary" : "secondary"}
              onClick={() => setMode("catalog")}
            >
              Clinic medicine list
            </Button>
            <Button
              type="button"
              size="sm"
              variant={mode === "other" ? "primary" : "secondary"}
              onClick={() => {
                setMode("other");
                setSuppliedByClinic(false);
              }}
            >
              Other medicine (buy elsewhere)
            </Button>
          </div>

          {mode === "catalog" ? (
            <>
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-md top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <Input
                  aria-label="Search medicines"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search medicines..."
                  className="pl-9"
                />
              </div>

              <div className="max-h-48 overflow-y-auto divide-y divide-border rounded border border-border">
                {filtered.length === 0 ? (
                  <p className="p-md font-body text-body-md text-text-secondary">
                    No matching medicines on the price list.
                  </p>
                ) : (
                  filtered.map((med) => (
                    <button
                      key={med.id}
                      type="button"
                      onClick={() => handleSelectMedicine(med)}
                      className={`flex w-full items-center justify-between gap-sm px-md py-sm text-left font-body text-body-md ${
                        selectedId === med.id
                          ? "bg-primary-tint text-primary-tint-text font-medium"
                          : "hover:bg-surface-subtle text-text-primary"
                      }`}
                    >
                      <div className="flex flex-col">
                        <span className="flex flex-wrap items-center gap-xs">
                          <span>{med.name}</span>
                          {med.strength ? (
                            <span className="text-text-secondary">{med.strength}</span>
                          ) : null}
                          {med.out_of_stock ? (
                            <Badge variant="pending">Out of stock</Badge>
                          ) : null}
                        </span>
                        <span className="font-caption text-caption text-text-secondary">
                          {med.unit || "unit"} · {med.category}
                        </span>
                      </div>
                      <span className="whitespace-nowrap tabular-nums text-text-secondary">
                        {formatUGX(med.default_price ?? 0)}
                      </span>
                    </button>
                  ))
                )}
              </div>

              {selectedMed?.out_of_stock ? (
                <div
                  role="alert"
                  className="flex items-start gap-sm rounded border border-status-pending-border bg-status-pending-bg px-md py-sm font-body text-body-md text-status-pending-text"
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span>
                    {selectedMed.name} is marked <strong>out of stock</strong>. &ldquo;Supplied by the clinic&rdquo; has been defaulted off, but you may switch it on if stock is available.
                  </span>
                </div>
              ) : null}
            </>
          ) : (
            <div className="grid grid-cols-1 gap-md sm:grid-cols-3">
              <FormField label="Medicine name" htmlFor="rx-free-name" required className="sm:col-span-3">
                <Input
                  id="rx-free-name"
                  value={freeName}
                  onChange={(e) => setFreeName(e.target.value)}
                  placeholder="e.g. Benzydamine oral spray"
                />
              </FormField>
              <FormField label="Strength" htmlFor="rx-free-strength" className="sm:col-span-2">
                <Input
                  id="rx-free-strength"
                  value={freeStrength}
                  onChange={(e) => setFreeStrength(e.target.value)}
                  placeholder="e.g. 0.15%"
                />
              </FormField>
              <FormField label="Unit" htmlFor="rx-free-unit">
                <Input
                  id="rx-free-unit"
                  value={freeUnit}
                  onChange={(e) => setFreeUnit(e.target.value)}
                  placeholder="e.g. bottle"
                />
              </FormField>
            </div>
          )}

          {allergyMatch ? (
            <div
              role="alert"
              className="flex flex-col gap-sm rounded border border-alert-danger-border bg-alert-danger-bg px-md py-sm text-alert-danger-text"
            >
              <div className="flex items-start gap-sm">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span className="font-body text-body-md">
                  <strong>Allergy warning:</strong> patient allergies list &ldquo;{patientAllergies}&rdquo; (matches <strong>{allergyMatch}</strong>). Confirm before prescribing.
                </span>
              </div>
              <label className="inline-flex cursor-pointer items-center gap-xs font-body text-body-medium">
                <input
                  type="checkbox"
                  checked={allergyConfirmed}
                  onChange={(e) => setAllergyConfirmed(e.target.checked)}
                />
                <span>I reviewed the allergy alert and confirm prescribing this medicine (logged in audit trail)</span>
              </label>
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
            <FormField label="Dose" htmlFor="rx-dose" required>
              <Input
                id="rx-dose"
                value={dose}
                onChange={(e) => setDose(e.target.value)}
                placeholder="e.g. 1 capsule"
              />
            </FormField>
            <FormField label="Frequency" htmlFor="rx-freq" required>
              <Input
                id="rx-freq"
                value={frequency}
                onChange={(e) => setFrequency(e.target.value)}
                placeholder="e.g. 3 times a day"
              />
            </FormField>
            <FormField label="Duration (days)" htmlFor="rx-dur">
              <Input
                id="rx-dur"
                type="number"
                min={1}
                max={365}
                value={durationDays}
                onChange={(e) => setDurationDays(e.target.value)}
                placeholder="e.g. 5"
              />
            </FormField>
            <FormField label="Quantity" htmlFor="rx-qty" required>
              <Input
                id="rx-qty"
                type="number"
                min={1}
                max={999}
                value={quantity}
                onChange={(e) => setQuantity(Math.max(1, Number(e.target.value) || 1))}
              />
            </FormField>
          </div>

          <FormField label="Instructions (optional)" htmlFor="rx-instr">
            <Input
              id="rx-instr"
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder="e.g. Take after meals"
            />
          </FormField>

          {mode === "catalog" ? (
            <label className="inline-flex cursor-pointer items-center justify-between gap-md rounded border border-border bg-surface-subtle px-md py-sm">
              <span className="inline-flex items-center gap-sm font-body text-body-md text-text-primary">
                <input
                  type="checkbox"
                  role="switch"
                  checked={suppliedByClinic}
                  onChange={(e) => setSuppliedByClinic(e.target.checked)}
                />
                <span>Supplied by the clinic</span>
              </span>
              <span className="font-body text-body-medium tabular-nums text-text-primary">
                {suppliedByClinic && selectedMed
                  ? formatUGX((selectedMed.default_price ?? 0) * quantity)
                  : "UGX 0 (external)"}
              </span>
            </label>
          ) : (
            <p className="font-caption text-caption text-text-secondary">
              Free-text medicines are marked as buy elsewhere (UGX 0 on clinic bill).
            </p>
          )}
        </div>

        <ModalFooter>
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            disabled={!canSubmit || isPending}
            onClick={() =>
              onSubmit({
                service_id: mode === "catalog" ? selectedId : null,
                medicine_name: mode === "other" ? freeName.trim() : null,
                strength: mode === "other" ? freeStrength.trim() || null : null,
                unit: mode === "other" ? freeUnit.trim() || null : null,
                dose: dose.trim(),
                frequency: frequency.trim(),
                duration_days: durationDays.trim() ? Number(durationDays) : null,
                quantity,
                instructions: instructions.trim() || null,
                supplied_by_clinic: mode === "catalog" ? suppliedByClinic : false,
                acknowledge_allergy: Boolean(allergyMatch && allergyConfirmed),
              })
            }
          >
            <Pill className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            <span>{isPending ? "Adding..." : "Add medicine"}</span>
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}

export function PlanNextStepsDialog({
  open,
  onOpenChange,
  plans,
  services,
  isPending,
  onAddProcedure,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  plans: TreatmentPlan[];
  services: ServiceItem[];
  isPending: boolean;
  onAddProcedure: (payload: {
    planId: number | null;
    newPlanTitle: string;
    service_id: number | null;
    description: string;
    tooth_number: string | null;
    quantity: number;
    unit_price: number;
  }) => void;
}) {
  const activePlans = React.useMemo(
    () => plans.filter((p) => p.status !== "cancelled" && p.status !== "completed"),
    [plans]
  );
  const clinicalServices = React.useMemo(
    () => services.filter((s) => s.is_active && (s.item_type ?? "service") === "service"),
    [services]
  );

  const [selectedPlanId, setSelectedPlanId] = React.useState<string>("");
  const [newPlanTitle, setNewPlanTitle] = React.useState("Follow-up treatment plan");
  const [serviceId, setServiceId] = React.useState<string>("");
  const [description, setDescription] = React.useState("");
  const [toothNumber, setToothNumber] = React.useState("");
  const [quantity, setQuantity] = React.useState(1);

  React.useEffect(() => {
    if (open) {
      setSelectedPlanId(activePlans[0] ? String(activePlans[0].id) : "new");
      setNewPlanTitle("Follow-up treatment plan");
      setServiceId("");
      setDescription("");
      setToothNumber("");
      setQuantity(1);
    }
  }, [open, activePlans]);

  const selectedService = clinicalServices.find((s) => String(s.id) === serviceId) ?? null;

  return (
    <Modal open={open} onOpenChange={onOpenChange}>
      <ModalContent
        title="Plan next steps"
        description="Add a planned procedure to an active treatment plan for future visits."
      >
        <div className="flex flex-col gap-md">
          <FormField label="Treatment plan" htmlFor="pns-plan" required>
            <Select value={selectedPlanId} onValueChange={setSelectedPlanId}>
              <SelectTrigger id="pns-plan">
                <SelectValue placeholder="Choose plan" />
              </SelectTrigger>
              <SelectContent>
                {activePlans.map((p) => (
                  <SelectItem key={p.id} value={String(p.id)}>
                    {p.title}
                  </SelectItem>
                ))}
                <SelectItem value="new">+ Create new treatment plan</SelectItem>
              </SelectContent>
            </Select>
          </FormField>

          {selectedPlanId === "new" ? (
            <FormField label="New plan title" htmlFor="pns-title" required>
              <Input
                id="pns-title"
                value={newPlanTitle}
                onChange={(e) => setNewPlanTitle(e.target.value)}
              />
            </FormField>
          ) : null}

          <FormField label="Select service" htmlFor="pns-svc">
            <Select
              value={serviceId}
              onValueChange={(v) => {
                setServiceId(v);
                const svc = clinicalServices.find((s) => String(s.id) === v);
                if (svc) setDescription(svc.name);
              }}
            >
              <SelectTrigger id="pns-svc">
                <SelectValue placeholder="Choose a clinical service" />
              </SelectTrigger>
              <SelectContent>
                {clinicalServices.map((s) => (
                  <SelectItem key={s.id} value={String(s.id)}>
                    {s.name} — {formatUGX(s.default_price ?? 0)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>

          <FormField label="Procedure description" htmlFor="pns-desc" required>
            <Input
              id="pns-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g. Crown placement"
            />
          </FormField>

          <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
            <FormField label="Tooth No." htmlFor="pns-tooth">
              <Input
                id="pns-tooth"
                value={toothNumber}
                onChange={(e) => setToothNumber(e.target.value)}
                placeholder="e.g. 36"
              />
            </FormField>
            <FormField label="Quantity" htmlFor="pns-qty" required>
              <Input
                id="pns-qty"
                type="number"
                min={1}
                value={quantity}
                onChange={(e) => setQuantity(Math.max(1, Number(e.target.value) || 1))}
              />
            </FormField>
          </div>
        </div>

        <ModalFooter>
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            disabled={
              !description.trim() ||
              (selectedPlanId === "new" && !newPlanTitle.trim()) ||
              isPending
            }
            onClick={() =>
              onAddProcedure({
                planId: selectedPlanId === "new" ? null : Number(selectedPlanId),
                newPlanTitle: newPlanTitle.trim(),
                service_id: serviceId ? Number(serviceId) : null,
                description: description.trim(),
                tooth_number: toothNumber.trim() || null,
                quantity,
                unit_price: selectedService?.default_price ?? 0,
              })
            }
          >
            {isPending ? "Saving..." : "Add to plan"}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}

export function AdminReasonModal({
  open,
  onOpenChange,
  title,
  description,
  reason,
  onReasonChange,
  onConfirm,
  isPending,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  reason: string;
  onReasonChange: (v: string) => void;
  onConfirm: () => void;
  isPending: boolean;
}) {
  return (
    <Modal open={open} onOpenChange={onOpenChange}>
      <ModalContent title={title} description={description}>
        <FormField label="Admin edit reason (min. 3 characters)" htmlFor="admin-lock-reason" required>
          <Textarea
            id="admin-lock-reason"
            value={reason}
            onChange={(e) => onReasonChange(e.target.value)}
            placeholder="Explain why you are editing a locked visit record"
          />
        </FormField>
        <ModalFooter>
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            disabled={reason.trim().length < 3 || isPending}
            onClick={onConfirm}
          >
            {isPending ? "Saving..." : "Confirm edit"}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
