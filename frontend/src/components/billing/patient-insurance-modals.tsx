import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle } from "lucide-react";
import {
  billingApi,
  type InsuranceRelationship,
  type PatientInsurance,
} from "@/api";
import { getPlainErrorMessage } from "@/lib/api-errors";
import { insuranceKeys } from "@/lib/insurance-keys";
import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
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
import { useToast } from "@/components/ui/toast";

const RELATIONSHIP_OPTIONS: Array<{ value: InsuranceRelationship; label: string }> = [
  { value: "self", label: "Self (Principal member)" },
  { value: "spouse", label: "Spouse" },
  { value: "child", label: "Child / Dependant" },
  { value: "parent", label: "Parent" },
  { value: "other", label: "Other dependant" },
];

export interface PatientInsuranceFormModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  patient: { id: number; full_name: string };
  editing?: PatientInsurance | null;
  initialProviderId?: number | null;
  onSaved?: (saved: PatientInsurance) => void;
}

export function PatientInsuranceFormModal({
  open,
  onOpenChange,
  patient,
  editing,
  initialProviderId,
  onSaved,
}: PatientInsuranceFormModalProps) {
  const isEdit = Boolean(editing);
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [providerId, setProviderId] = React.useState("");
  const [memberNumber, setMemberNumber] = React.useState("");
  const [policyNumber, setPolicyNumber] = React.useState("");
  const [schemeName, setSchemeName] = React.useState("");
  const [relationship, setRelationship] = React.useState<InsuranceRelationship>("self");
  const [principalName, setPrincipalName] = React.useState("");
  const [principalMemberNumber, setPrincipalMemberNumber] = React.useState("");
  const [employerName, setEmployerName] = React.useState("");
  const [validFrom, setValidFrom] = React.useState("");
  const [validTo, setValidTo] = React.useState("");
  const [copayOverride, setCopayOverride] = React.useState("");
  const [coverageNotes, setCoverageNotes] = React.useState("");
  const [serverError, setServerError] = React.useState<string | null>(null);

  const providersQuery = useQuery({
    queryKey: insuranceKeys.providers(),
    queryFn: () => billingApi.listInsuranceProviders(),
    enabled: open,
  });

  const activeProviders = React.useMemo(
    () => (providersQuery.data?.data ?? []).filter((p) => p.is_active),
    [providersQuery.data]
  );

  React.useEffect(() => {
    if (!open) return;
    setServerError(null);
    if (editing) {
      setProviderId(String(editing.insurance_provider_id));
      setMemberNumber(editing.member_number ?? "");
      setPolicyNumber(editing.policy_number ?? "");
      setSchemeName(editing.scheme_name ?? "");
      setRelationship(editing.relationship_to_principal ?? "self");
      setPrincipalName(editing.principal_name ?? "");
      setPrincipalMemberNumber(editing.principal_member_number ?? "");
      setEmployerName(editing.employer_name ?? "");
      setValidFrom(editing.valid_from ?? "");
      setValidTo(editing.valid_to ?? "");
      setCopayOverride(
        editing.copay_percent_override !== null && editing.copay_percent_override !== undefined
          ? String(editing.copay_percent_override)
          : ""
      );
      setCoverageNotes(editing.coverage_notes ?? "");
    } else {
      setProviderId(initialProviderId ? String(initialProviderId) : "");
      setMemberNumber("");
      setPolicyNumber("");
      setSchemeName("");
      setRelationship("self");
      setPrincipalName("");
      setPrincipalMemberNumber("");
      setEmployerName("");
      setValidFrom("");
      setValidTo("");
      setCopayOverride("");
      setCoverageNotes("");
    }
  }, [open, editing, initialProviderId]);

  const parsedCopay = copayOverride.trim() === "" ? null : Number(copayOverride);
  const copayValid =
    parsedCopay === null ||
    (Number.isInteger(parsedCopay) && parsedCopay >= 0 && parsedCopay <= 100);
  const dateRangeValid = !validFrom || !validTo || validTo >= validFrom;

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = {
        insurance_provider_id: Number(providerId),
        member_number: memberNumber.trim(),
        policy_number: policyNumber.trim() || null,
        scheme_name: schemeName.trim() || null,
        relationship_to_principal: relationship,
        principal_name: relationship !== "self" ? principalName.trim() || null : null,
        principal_member_number:
          relationship !== "self" ? principalMemberNumber.trim() || null : null,
        employer_name: relationship !== "self" ? employerName.trim() || null : null,
        valid_from: validFrom || null,
        valid_to: validTo || null,
        copay_percent_override: parsedCopay,
        coverage_notes: coverageNotes.trim() || null,
      };
      return isEdit && editing
        ? billingApi.updatePatientInsurance(patient.id, editing.id, payload)
        : billingApi.addPatientInsurance(patient.id, payload);
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: insuranceKeys.patientPolicies(patient.id) });
      queryClient.invalidateQueries({ queryKey: ["patients"] });
      queryClient.invalidateQueries({ queryKey: ["visits"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      toast({
        variant: "success",
        title: isEdit ? "Insurance policy updated" : "Insurance policy linked to patient",
      });
      onOpenChange(false);
      onSaved?.(res.data);
    },
    onError: (err) => {
      const msg = getPlainErrorMessage(err);
      setServerError(msg);
      toast({
        variant: "error",
        title: isEdit ? "Could not update policy" : "Could not save policy",
        description: msg,
      });
    },
  });

  const canSubmit =
    Boolean(providerId) &&
    Boolean(memberNumber.trim()) &&
    copayValid &&
    dateRangeValid &&
    !saveMutation.isPending;

  return (
    <Modal open={open} onOpenChange={onOpenChange}>
      <ModalContent
        title={isEdit ? "Edit patient insurance" : "Add patient insurance"}
        description={
          isEdit
            ? `Update insurance policy for ${patient.full_name}.`
            : `Link an insurance policy to ${patient.full_name}.`
        }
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

        {isEdit && editing?.verification_status === "verified" ? (
          <div className="mb-md flex items-start gap-sm rounded border border-status-pending-border bg-status-pending-bg px-md py-sm font-caption text-caption text-status-pending-text">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>
              Changing the provider, member number, validity dates, or relationship resets verification status to Unverified.
            </span>
          </div>
        ) : null}

        <div className="flex flex-col gap-md">
          <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
            <FormField label="Insurance provider" htmlFor="pi-prov" required>
              <Select value={providerId} onValueChange={setProviderId}>
                <SelectTrigger id="pi-prov">
                  <SelectValue placeholder="Select active provider" />
                </SelectTrigger>
                <SelectContent>
                  {activeProviders.map((p) => (
                    <SelectItem key={p.id} value={String(p.id)}>
                      {p.name}
                    </SelectItem>
                  ))}
                  {isEdit &&
                  editing &&
                  !activeProviders.some((p) => p.id === editing.insurance_provider_id) ? (
                    <SelectItem value={String(editing.insurance_provider_id)}>
                      {editing.provider_name} (Inactive)
                    </SelectItem>
                  ) : null}
                </SelectContent>
              </Select>
            </FormField>

            <FormField label="Member number" htmlFor="pi-mem" required>
              <Input
                id="pi-mem"
                value={memberNumber}
                onChange={(e) => setMemberNumber(e.target.value)}
                placeholder="e.g. AAR-UG-448210"
              />
            </FormField>
          </div>

          <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
            <FormField label="Policy number" htmlFor="pi-policy">
              <Input
                id="pi-policy"
                value={policyNumber}
                onChange={(e) => setPolicyNumber(e.target.value)}
                placeholder="e.g. POL-2026-0192"
              />
            </FormField>

            <FormField label="Scheme name" htmlFor="pi-scheme">
              <Input
                id="pi-scheme"
                value={schemeName}
                onChange={(e) => setSchemeName(e.target.value)}
                placeholder="e.g. Executive Dental Plus"
              />
            </FormField>
          </div>

          <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
            <FormField label="Relationship to principal" htmlFor="pi-rel">
              <Select
                value={relationship}
                onValueChange={(v) => setRelationship(v as InsuranceRelationship)}
              >
                <SelectTrigger id="pi-rel">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {RELATIONSHIP_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>

            <FormField
              label="Co-pay override (%)"
              htmlFor="pi-copay"
              hint="Leave blank to use provider default"
              error={!copayValid ? "Enter a whole number from 0 to 100." : undefined}
            >
              <Input
                id="pi-copay"
                type="number"
                min={0}
                max={100}
                step={1}
                value={copayOverride}
                onChange={(e) => setCopayOverride(e.target.value)}
                placeholder="Provider default"
              />
            </FormField>
          </div>

          {relationship !== "self" ? (
            <div className="grid grid-cols-1 gap-md rounded border border-border bg-surface-subtle/40 p-md sm:grid-cols-3">
              <FormField label="Principal name" htmlFor="pi-principal-name">
                <Input
                  id="pi-principal-name"
                  value={principalName}
                  onChange={(e) => setPrincipalName(e.target.value)}
                  placeholder="Full name of holder"
                />
              </FormField>
              <FormField label="Principal member #" htmlFor="pi-principal-mem">
                <Input
                  id="pi-principal-mem"
                  value={principalMemberNumber}
                  onChange={(e) => setPrincipalMemberNumber(e.target.value)}
                  placeholder="Holder member #"
                />
              </FormField>
              <FormField label="Employer name" htmlFor="pi-employer">
                <Input
                  id="pi-employer"
                  value={employerName}
                  onChange={(e) => setEmployerName(e.target.value)}
                  placeholder="e.g. Stanbic Bank Uganda"
                />
              </FormField>
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
            <FormField label="Valid from" htmlFor="pi-valid-from">
              <DatePicker id="pi-valid-from" value={validFrom} onChange={setValidFrom} />
            </FormField>
            <FormField
              label="Valid to"
              htmlFor="pi-valid-to"
              error={!dateRangeValid ? "Valid to must be on or after valid from." : undefined}
            >
              <DatePicker id="pi-valid-to" value={validTo} onChange={setValidTo} />
            </FormField>
          </div>

          <FormField label="Coverage notes" htmlFor="pi-notes">
            <Textarea
              id="pi-notes"
              value={coverageNotes}
              onChange={(e) => setCoverageNotes(e.target.value)}
              placeholder="e.g. 80% restorative, excludes cosmetic whitening"
            />
          </FormField>
        </div>

        <ModalFooter>
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            disabled={!canSubmit}
            onClick={() => saveMutation.mutate()}
          >
            {saveMutation.isPending
              ? "Saving..."
              : isEdit
                ? "Save changes"
                : "Save insurance"}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}

export interface VerifyInsuranceModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: "verify" | "reject";
  patientId: number;
  policy: PatientInsurance | null;
  onCompleted?: (updated: PatientInsurance) => void;
}

export function VerifyInsuranceModal({
  open,
  onOpenChange,
  mode,
  patientId,
  policy,
  onCompleted,
}: VerifyInsuranceModalProps) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [note, setNote] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (open) {
      setNote("");
      setError(null);
    }
  }, [open, policy, mode]);

  const minChars = mode === "verify" ? 5 : 3;

  const mutation = useMutation({
    mutationFn: () => {
      if (!policy) throw new Error("Policy not selected.");
      return mode === "verify"
        ? billingApi.verifyPatientInsurance(patientId, policy.id, note.trim())
        : billingApi.rejectPatientInsuranceVerification(patientId, policy.id, note.trim());
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: insuranceKeys.patientPolicies(patientId) });
      queryClient.invalidateQueries({ queryKey: ["patients"] });
      queryClient.invalidateQueries({ queryKey: ["visits"] });
      toast({
        variant: mode === "verify" ? "success" : "info",
        title: mode === "verify" ? "Insurance policy verified" : "Insurance verification rejected",
      });
      onOpenChange(false);
      onCompleted?.(res.data);
    },
    onError: (err) => {
      const msg = getPlainErrorMessage(err);
      setError(msg);
      toast({
        variant: "error",
        title: "Verification action failed",
        description: msg,
      });
    },
  });

  return (
    <Modal open={open} onOpenChange={onOpenChange}>
      <ModalContent
        title={mode === "verify" ? "Verify insurance policy" : "Reject insurance verification"}
        description={
          policy
            ? `${policy.provider_name} · Member #${policy.member_number || "Missing"}`
            : undefined
        }
      >
        {error ? (
          <div
            role="alert"
            className="mb-md rounded border border-alert-danger-border bg-alert-danger-bg px-md py-sm font-body text-body-md text-alert-danger-text"
          >
            {error}
          </div>
        ) : null}

        <FormField
          label={
            mode === "verify"
              ? "Verification note (min. 5 characters)"
              : "Rejection reason"
          }
          htmlFor="verify-ins-note"
          required
        >
          <Textarea
            id="verify-ins-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={
              mode === "verify"
                ? "e.g. Checked member card and confirmed active cover via Jubilee portal"
                : "e.g. Card reported suspended on insurer portal"
            }
          />
        </FormField>

        <ModalFooter>
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            variant={mode === "verify" ? "primary" : "destructive"}
            disabled={note.trim().length < minChars || mutation.isPending}
            onClick={() => mutation.mutate()}
          >
            {mutation.isPending
              ? "Saving..."
              : mode === "verify"
                ? "Confirm verified"
                : "Reject verification"}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}

export interface DeactivateInsuranceModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  patientId: number;
  policy: PatientInsurance | null;
}

export function DeactivateInsuranceModal({
  open,
  onOpenChange,
  patientId,
  policy,
}: DeactivateInsuranceModalProps) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [reason, setReason] = React.useState("");

  React.useEffect(() => {
    if (open) setReason("");
  }, [open, policy]);

  const mutation = useMutation({
    mutationFn: () => {
      if (!policy) throw new Error("Policy not selected.");
      return billingApi.updatePatientInsurance(patientId, policy.id, {
        is_active: false,
        reason: reason.trim() || null,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: insuranceKeys.patientPolicies(patientId) });
      queryClient.invalidateQueries({ queryKey: ["patients"] });
      queryClient.invalidateQueries({ queryKey: ["visits"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      toast({ variant: "info", title: "Insurance policy deactivated" });
      onOpenChange(false);
    },
    onError: (err) => {
      toast({
        variant: "error",
        title: "Could not deactivate policy",
        description: getPlainErrorMessage(err),
      });
    },
  });

  return (
    <Modal open={open} onOpenChange={onOpenChange}>
      <ModalContent
        title="Deactivate insurance policy"
        description={
          policy
            ? `${policy.provider_name} · Member #${policy.member_number || "Missing"}. The record is kept for history.`
            : undefined
        }
      >
        <FormField label="Reason (optional)" htmlFor="deact-ins-reason">
          <Input
            id="deact-ins-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Patient changed employer or scheme"
          />
        </FormField>
        <ModalFooter>
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={mutation.isPending}
            onClick={() => mutation.mutate()}
          >
            {mutation.isPending ? "Deactivating..." : "Deactivate policy"}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
