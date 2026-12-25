import * as React from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  billingApi,
  type ClaimSubmissionMethod,
  type InsuranceProvider,
} from "@/api";
import { getPlainErrorMessage } from "@/lib/api-errors";
import { insuranceKeys } from "@/lib/insurance-keys";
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
import { useToast } from "@/components/ui/toast";

export interface ProviderFormModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  provider?: InsuranceProvider | null;
}

const SUBMISSION_OPTIONS: Array<{ value: ClaimSubmissionMethod; label: string }> = [
  { value: "email", label: "Email" },
  { value: "portal", label: "Online portal" },
  { value: "hand_delivery", label: "Hand delivery" },
  { value: "other", label: "Other" },
];

export function ProviderFormModal({
  open,
  onOpenChange,
  provider,
}: ProviderFormModalProps) {
  const isEdit = Boolean(provider);
  const queryClient = useQueryClient();
  const { toast } = useToast();

  // Basic
  const [name, setName] = React.useState("");
  const [contact, setContact] = React.useState("+256 ");
  const [isActive, setIsActive] = React.useState(true);
  const [notes, setNotes] = React.useState("");

  // Coverage
  const [coversConsultation, setCoversConsultation] = React.useState(true);
  const [coversMedicines, setCoversMedicines] = React.useState(true);
  const [defaultCopayPercent, setDefaultCopayPercent] = React.useState("0");

  // Claims
  const [submissionMethod, setSubmissionMethod] = React.useState<string>("none");
  const [claimEmail, setClaimEmail] = React.useState("");
  const [portalUrl, setPortalUrl] = React.useState("");
  const [paymentTermsDays, setPaymentTermsDays] = React.useState("");
  const [requiresSignedForm, setRequiresSignedForm] = React.useState(true);
  const [claimNotes, setClaimNotes] = React.useState("");

  const [serverError, setServerError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) return;
    setServerError(null);
    if (provider) {
      setName(provider.name);
      setContact(provider.contact);
      setIsActive(Boolean(provider.is_active));
      setNotes(provider.notes ?? "");
      setCoversConsultation(provider.covers_consultation ?? true);
      setCoversMedicines(provider.covers_medicines ?? true);
      setDefaultCopayPercent(String(provider.default_copay_percent ?? 0));
      setSubmissionMethod(provider.claim_submission_method ?? "none");
      setClaimEmail(provider.claim_email ?? "");
      setPortalUrl(provider.portal_url ?? "");
      setPaymentTermsDays(
        provider.payment_terms_days !== null && provider.payment_terms_days !== undefined
          ? String(provider.payment_terms_days)
          : ""
      );
      setRequiresSignedForm(provider.requires_signed_form ?? true);
      setClaimNotes(provider.claim_notes ?? "");
    } else {
      setName("");
      setContact("+256 ");
      setIsActive(true);
      setNotes("");
      setCoversConsultation(true);
      setCoversMedicines(true);
      setDefaultCopayPercent("0");
      setSubmissionMethod("none");
      setClaimEmail("");
      setPortalUrl("");
      setPaymentTermsDays("");
      setRequiresSignedForm(true);
      setClaimNotes("");
    }
  }, [open, provider]);

  const parsedCopay = Number(defaultCopayPercent);
  const copayValid =
    defaultCopayPercent.trim() !== "" &&
    Number.isInteger(parsedCopay) &&
    parsedCopay >= 0 &&
    parsedCopay <= 100;

  const parsedTerms = paymentTermsDays.trim() === "" ? null : Number(paymentTermsDays);
  const termsValid =
    parsedTerms === null ||
    (Number.isInteger(parsedTerms) && parsedTerms >= 0 && parsedTerms <= 365);

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = {
        name: name.trim(),
        contact: contact.trim(),
        notes: notes.trim() || null,
        is_active: isActive,
        covers_consultation: coversConsultation,
        covers_medicines: coversMedicines,
        default_copay_percent: parsedCopay,
        requires_signed_form: requiresSignedForm,
        claim_submission_method:
          submissionMethod === "none" ? null : (submissionMethod as ClaimSubmissionMethod),
        claim_email: claimEmail.trim() || null,
        portal_url: portalUrl.trim() || null,
        payment_terms_days: parsedTerms,
        claim_notes: claimNotes.trim() || null,
      };
      return isEdit && provider
        ? billingApi.updateInsuranceProvider(provider.id, payload)
        : billingApi.createInsuranceProvider(payload);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: insuranceKeys.all });
      queryClient.invalidateQueries({ queryKey: ["patients"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      toast({
        variant: "success",
        title: isEdit ? "Insurance provider updated" : "Insurance provider added",
      });
      onOpenChange(false);
    },
    onError: (err) => {
      const msg = getPlainErrorMessage(err);
      setServerError(msg);
      toast({
        variant: "error",
        title: isEdit ? "Could not update provider" : "Could not add provider",
        description: msg,
      });
    },
  });

  const canSubmit =
    Boolean(name.trim()) &&
    Boolean(contact.trim()) &&
    copayValid &&
    termsValid &&
    !saveMutation.isPending;

  return (
    <Modal open={open} onOpenChange={onOpenChange}>
      <ModalContent
        title={isEdit ? `Edit ${provider?.name ?? "provider"}` : "Add insurance provider"}
        description="Configure insurer details, coverage defaults, and claim submission preferences."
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

        <div className="flex flex-col gap-lg">
          {/* Basic section */}
          <section className="flex flex-col gap-md">
            <h3 className="border-b border-border pb-xs font-title text-card-title text-text-primary">
              Basic
            </h3>
            <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
              <FormField label="Provider name" htmlFor="ip-name" required>
                <Input
                  id="ip-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. ICEA Lion Health"
                />
              </FormField>
              <FormField label="Contact phone" htmlFor="ip-contact" required>
                <Input
                  id="ip-contact"
                  value={contact}
                  onChange={(e) => setContact(e.target.value)}
                  placeholder="e.g. +256 414 332 700"
                />
              </FormField>
            </div>
            <FormField label="General notes" htmlFor="ip-notes">
              <Input
                id="ip-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Pre-auth rules or billing desk contact"
              />
            </FormField>
            <label className="inline-flex cursor-pointer items-center gap-sm font-body text-body-md text-text-primary">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
              />
              <span>Active (accepted for new policies and website listing)</span>
            </label>
          </section>

          {/* Coverage section */}
          <section className="flex flex-col gap-md">
            <h3 className="border-b border-border pb-xs font-title text-card-title text-text-primary">
              Coverage
            </h3>
            <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
              <div className="flex flex-col gap-sm">
                <label className="inline-flex cursor-pointer items-center gap-sm font-body text-body-md text-text-primary">
                  <input
                    type="checkbox"
                    checked={coversConsultation}
                    onChange={(e) => setCoversConsultation(e.target.checked)}
                  />
                  <span>Covers consultation fees</span>
                </label>
                <label className="inline-flex cursor-pointer items-center gap-sm font-body text-body-md text-text-primary">
                  <input
                    type="checkbox"
                    checked={coversMedicines}
                    onChange={(e) => setCoversMedicines(e.target.checked)}
                  />
                  <span>Covers clinic-supplied medicines</span>
                </label>
              </div>
              <FormField
                label="Default co-pay (%)"
                htmlFor="ip-copay"
                hint="The patient pays this share; 0 means the insurer pays everything"
                error={!copayValid ? "Enter a whole number from 0 to 100." : undefined}
              >
                <Input
                  id="ip-copay"
                  type="number"
                  min={0}
                  max={100}
                  step={1}
                  value={defaultCopayPercent}
                  onChange={(e) => setDefaultCopayPercent(e.target.value)}
                />
              </FormField>
            </div>
          </section>

          {/* Claims section */}
          <section className="flex flex-col gap-md">
            <h3 className="border-b border-border pb-xs font-title text-card-title text-text-primary">
              Claims
            </h3>
            <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
              <FormField label="Submission method" htmlFor="ip-claim-method">
                <Select value={submissionMethod} onValueChange={setSubmissionMethod}>
                  <SelectTrigger id="ip-claim-method">
                    <SelectValue placeholder="Not specified" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Not specified</SelectItem>
                    {SUBMISSION_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
              <FormField
                label="Payment terms (days)"
                htmlFor="ip-terms"
                error={!termsValid ? "Enter a whole number between 0 and 365." : undefined}
              >
                <Input
                  id="ip-terms"
                  type="number"
                  min={0}
                  max={365}
                  step={1}
                  value={paymentTermsDays}
                  onChange={(e) => setPaymentTermsDays(e.target.value)}
                  placeholder="e.g. 30"
                />
              </FormField>
            </div>
            <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
              <FormField label="Claims email" htmlFor="ip-claim-email">
                <Input
                  id="ip-claim-email"
                  type="email"
                  value={claimEmail}
                  onChange={(e) => setClaimEmail(e.target.value)}
                  placeholder="claims@insurer.co.ug"
                />
              </FormField>
              <FormField label="Provider portal URL" htmlFor="ip-portal-url">
                <Input
                  id="ip-portal-url"
                  type="url"
                  value={portalUrl}
                  onChange={(e) => setPortalUrl(e.target.value)}
                  placeholder="https://portal.insurer.co.ug"
                />
              </FormField>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-sm font-body text-body-md text-text-primary">
              <input
                type="checkbox"
                checked={requiresSignedForm}
                onChange={(e) => setRequiresSignedForm(e.target.checked)}
              />
              <span>Requires signed claim form from patient</span>
            </label>
            <FormField label="Claim submission notes" htmlFor="ip-claim-notes">
              <Textarea
                id="ip-claim-notes"
                value={claimNotes}
                onChange={(e) => setClaimNotes(e.target.value)}
                placeholder="Batch deadlines, supporting documents, or portal login notes"
              />
            </FormField>
          </section>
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
            {saveMutation.isPending ? "Saving..." : isEdit ? "Save changes" : "Save provider"}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
