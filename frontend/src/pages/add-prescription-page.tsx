import * as React from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, AlertTriangle, ArrowLeft, Lock, Pill, Plus, Search } from "lucide-react";
import { clinicalApi, patientsApi, type ServiceItem } from "@/api";
import { useAuth } from "@/context/auth-context";
import { getPlainErrorMessage } from "@/lib/api-errors";
import { formatUGX } from "@/lib/formatters";
import { detectLocalAllergyMatch } from "@/components/clinical/workspace-dialogs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";

export function AddPrescriptionPage() {
  const { id, visitId: visitIdParam } = useParams<{ id: string; visitId: string }>();
  const [searchParams] = useSearchParams();
  const patientId = Number(id);
  const visitId = Number(visitIdParam);
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const initialEditReason = searchParams.get("edit_reason") ?? "";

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
  const [adminEditReason, setAdminEditReason] = React.useState(initialEditReason);
  const [serverError, setServerError] = React.useState<string | null>(null);
  const [stayOnPage, setStayOnPage] = React.useState(false);

  const isAdmin = user?.role === "admin";
  const isDentist = user?.role === "dentist";
  const canPrescribeRole = isAdmin || isDentist;

  const visitPath = `/patients/${patientId}/visits/${visitId}`;

  const patientQuery = useQuery({
    queryKey: ["patients", patientId],
    queryFn: () => patientsApi.get(patientId),
    enabled: canPrescribeRole && Number.isFinite(patientId) && patientId > 0,
  });

  const visitQuery = useQuery({
    queryKey: ["clinical", "visit", visitId],
    queryFn: () => clinicalApi.getVisit(visitId),
    enabled: canPrescribeRole && Number.isFinite(visitId) && visitId > 0,
  });

  const servicesQuery = useQuery({
    queryKey: ["services", "workspace"],
    queryFn: () => clinicalApi.listServices({ for_workspace: true }),
    enabled: canPrescribeRole,
  });

  const resetForm = () => {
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
    setServerError(null);
  };

  const addMutation = useMutation({
    mutationFn: () => {
      const visit = visitQuery.data?.data;
      const isLocked = visit ? visit.status !== "with_doctor" : false;
      const lockReason = isLocked && isAdmin ? adminEditReason.trim() : undefined;
      if (isLocked && (!lockReason || lockReason.length < 3)) {
        throw new Error("Enter an Admin edit reason (at least 3 characters) for a locked visit.");
      }
      return clinicalApi.addPrescriptionItem(visitId, {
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
        ...(lockReason ? { edit_reason: lockReason } : {}),
      });
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["clinical", "visit", visitId] });
      queryClient.invalidateQueries({ queryKey: ["clinical", "visits", patientId] });
      toast({
        variant: "success",
        title: "Medicine added to prescription",
        description: res.allergy_warning
          ? "Allergy acknowledgement recorded in the audit log."
          : undefined,
      });
      if (stayOnPage) {
        resetForm();
      } else {
        navigate(visitPath, { replace: true });
      }
    },
    onError: (err) => setServerError(getPlainErrorMessage(err)),
  });

  const patient = patientQuery.data?.data;
  const visit = visitQuery.data?.data;
  const activeMedicines = React.useMemo(
    () => (servicesQuery.data?.data ?? []).filter((m) => m.is_active && m.item_type === "medicine"),
    [servicesQuery.data]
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
    () => (activeMedName ? detectLocalAllergyMatch(patient?.allergies, activeMedName) : null),
    [patient?.allergies, activeMedName]
  );

  React.useEffect(() => {
    setAllergyConfirmed(false);
  }, [selectedId, freeName, mode]);

  if (!canPrescribeRole) {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-lg">
        <Card>
          <CardContent className="flex flex-col items-start gap-md py-xl">
            <div className="flex items-center gap-sm text-alert-danger-text">
              <Lock className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
              <h2 className="font-title text-section-title">You do not have access</h2>
            </div>
            <p className="font-body text-body-md text-text-secondary">
              Only the assigned dentist or an Admin can add prescription medicines.
            </p>
            <Button variant="secondary" asChild>
              <Link to={visitPath}>Back to visit</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (patientQuery.isLoading || visitQuery.isLoading) {
    return (
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-md">
        <div className="h-20 animate-pulse rounded border border-border bg-surface" />
        <div className="h-96 animate-pulse rounded border border-border bg-surface" />
      </div>
    );
  }

  if (patientQuery.isError || visitQuery.isError || !patient || !visit) {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-lg">
        <Card>
          <CardContent className="flex flex-col items-start gap-md py-xl">
            <div className="flex items-center gap-sm text-alert-danger-text">
              <AlertCircle className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
              <h2 className="font-title text-section-title">Visit not found</h2>
            </div>
            <Button variant="secondary" asChild>
              <Link to={`/patients/${patientId}`}>Back to patient</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const isLocked = visit.status !== "with_doctor";
  const isAssignedDentist = isDentist && visit.dentist_id === user?.id;
  const canEdit = isAdmin || (isAssignedDentist && !isLocked);

  if (!canEdit) {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-lg">
        <Card>
          <CardContent className="flex flex-col items-start gap-md py-xl">
            <div className="flex items-center gap-sm text-alert-danger-text">
              <Lock className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
              <h2 className="font-title text-section-title">Prescription is locked</h2>
            </div>
            <p className="font-body text-body-md text-text-secondary">
              This visit has already been sent to billing and cannot be edited by the dentist.
            </p>
            <Button variant="secondary" asChild>
              <Link to={visitPath}>Back to clinical visit</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const handleSelectMedicine = (med: ServiceItem) => {
    setSelectedId(med.id);
    setSuppliedByClinic(!med.out_of_stock);
  };

  const canSubmit =
    Boolean(activeMedName) &&
    dose.trim().length > 0 &&
    frequency.trim().length > 0 &&
    quantity >= 1 &&
    (!allergyMatch || allergyConfirmed) &&
    (!isLocked || adminEditReason.trim().length >= 3);

  const existingItems = visit.prescription?.items ?? [];

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-lg">
      <div className="flex items-center justify-between gap-md">
        <Link
          to={visitPath}
          className="inline-flex items-center gap-xs font-label text-label-sm text-text-secondary hover:text-text-primary hover:underline"
        >
          <ArrowLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          <span>Back to clinical visit</span>
        </Link>
        {existingItems.length > 0 ? (
          <Badge variant="neutral">
            {existingItems.length} medicine(s) already on prescription
          </Badge>
        ) : null}
      </div>

      {/* Patient & Allergy Summary */}
      <Card>
        <CardContent className="flex flex-col gap-sm pt-lg">
          <div className="flex flex-wrap items-center justify-between gap-sm">
            <div className="flex flex-wrap items-center gap-sm">
              <h1 className="font-title text-page-title text-text-primary">Add prescription</h1>
              <Badge variant="neutral" className="tabular-nums">
                {patient.patient_number}
              </Badge>
            </div>
            <span className="font-body text-body-md text-text-secondary">
              Patient: <strong className="text-text-primary">{patient.full_name}</strong> · Visit #{visit.id}
            </span>
          </div>

          {patient.allergies || patient.chronic_conditions ? (
            <div
              role="alert"
              className="flex flex-wrap items-center gap-sm rounded border border-alert-danger-border bg-alert-danger-bg px-md py-sm text-alert-danger-text"
            >
              <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              {patient.allergies ? (
                <span className="font-body text-body-semibold">Allergies: {patient.allergies}</span>
              ) : null}
              {patient.allergies && patient.chronic_conditions ? <span aria-hidden="true">·</span> : null}
              {patient.chronic_conditions ? (
                <span className="font-body text-body-semibold">
                  Chronic conditions: {patient.chronic_conditions}
                </span>
              ) : null}
            </div>
          ) : null}
        </CardContent>
      </Card>

      {isLocked && isAdmin ? (
        <Card>
          <CardContent className="pt-lg">
            <FormField
              label="Admin edit reason (required for locked visit)"
              htmlFor="rx-page-admin-reason"
              required
            >
              <Input
                id="rx-page-admin-reason"
                value={adminEditReason}
                onChange={(e) => setAdminEditReason(e.target.value)}
                placeholder="e.g. Adding missed post-operative analgesic"
              />
            </FormField>
          </CardContent>
        </Card>
      ) : null}

      {serverError ? (
        <div
          role="alert"
          className="rounded border border-alert-danger-border bg-alert-danger-bg px-lg py-md font-body text-body-md text-alert-danger-text"
        >
          {serverError}
        </div>
      ) : null}

      {/* Prescription Medicine Form */}
      <Card>
        <CardHeader>
          <CardTitle>Medicine details</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-lg">
          <div className="flex flex-wrap items-center gap-xs" role="group" aria-label="Medicine source">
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
            <div className="flex flex-col gap-md">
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
                  placeholder="Search clinic medicines by name, strength, or category..."
                  className="pl-9"
                />
              </div>

              <div className="max-h-72 overflow-y-auto divide-y divide-border rounded border border-border">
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
            </div>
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
                  <strong>Allergy warning:</strong> patient allergies list &ldquo;{patient.allergies}&rdquo; (matches <strong>{allergyMatch}</strong>). Confirm before prescribing.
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

          <div className="flex flex-wrap items-center justify-between gap-sm border-t border-border pt-lg">
            <Button type="button" variant="secondary" asChild>
              <Link to={visitPath}>Cancel</Link>
            </Button>
            <div className="flex flex-wrap items-center gap-sm">
              <Button
                type="button"
                variant="secondary"
                disabled={!canSubmit || addMutation.isPending}
                onClick={() => {
                  setStayOnPage(true);
                  addMutation.mutate();
                }}
              >
                <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>{addMutation.isPending && stayOnPage ? "Saving..." : "Save & add another"}</span>
              </Button>
              <Button
                type="button"
                variant="primary"
                disabled={!canSubmit || addMutation.isPending}
                onClick={() => {
                  setStayOnPage(false);
                  addMutation.mutate();
                }}
              >
                <Pill className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>{addMutation.isPending && !stayOnPage ? "Saving..." : "Save & return to visit"}</span>
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
