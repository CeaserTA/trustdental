import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  ExternalLink,
  FileCheck2,
  Printer,
  Upload,
} from "lucide-react";
import {
  billingApi,
  type InsuranceVisitFormSummary,
} from "@/api";
import { useAuth } from "@/context/auth-context";
import { getPlainErrorMessage } from "@/lib/api-errors";
import { getClinicNowParts } from "@/lib/clinic-clock";
import { formatDateTime } from "@/lib/formatters";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? "/api/v1").replace(/\/+$/, "");

export function insuranceFormStatusBadge(status: InsuranceVisitFormSummary["form_status"]) {
  if (status === "signed") {
    return <Badge variant="paid">Signed</Badge>;
  }
  if (status === "pending_signature") {
    return <Badge variant="pending">Awaiting signature</Badge>;
  }
  if (status === "not_printed") {
    return <Badge variant="neutral">Not printed</Badge>;
  }
  return null;
}

export interface MarkFormSignedModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  visitId: number;
  patientName?: string;
  formNumber?: string | null;
  patientIsMinor?: boolean;
  patientAdultAge?: number;
  onSigned?: (summary: InsuranceVisitFormSummary) => void;
}

export function MarkFormSignedModal({
  open,
  onOpenChange,
  visitId,
  patientName,
  formNumber,
  patientIsMinor = false,
  patientAdultAge = 18,
  onSigned,
}: MarkFormSignedModalProps) {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [signerType, setSignerType] = React.useState<"patient" | "guardian">(
    patientIsMinor ? "guardian" : "patient"
  );
  const [guardianName, setGuardianName] = React.useState("");
  const [guardianRelationship, setGuardianRelationship] = React.useState("Parent");
  const [guardianPhone, setGuardianPhone] = React.useState("");
  const [signedDate, setSignedDate] = React.useState(() => getClinicNowParts().date);
  const [scanFile, setScanFile] = React.useState<File | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (open) {
      setSignerType(patientIsMinor ? "guardian" : "patient");
      setGuardianName("");
      setGuardianRelationship("Parent");
      setGuardianPhone("");
      setSignedDate(getClinicNowParts().date);
      setScanFile(null);
      setError(null);
    }
  }, [open, patientIsMinor]);

  const effectiveSigner: "patient" | "guardian" = patientIsMinor ? "guardian" : signerType;
  const requiresGuardian = effectiveSigner === "guardian";

  const signMutation = useMutation({
    mutationFn: () =>
      billingApi.markInsuranceFormSigned(visitId, {
        signer_type: effectiveSigner,
        guardian_name: requiresGuardian ? guardianName.trim() : undefined,
        guardian_relationship: requiresGuardian ? guardianRelationship.trim() : undefined,
        guardian_phone: requiresGuardian ? guardianPhone.trim() : undefined,
        signed_at: signedDate || undefined,
        scan: scanFile,
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["visits"] });
      queryClient.invalidateQueries({ queryKey: ["insurance-forms"] });
      queryClient.invalidateQueries({ queryKey: ["invoices"] });
      toast({
        variant: "success",
        title: "Insurance visit form marked as signed",
        description: res.form?.form_number ? `${res.form.form_number} recorded.` : undefined,
      });
      onSigned?.(res.data);
      onOpenChange(false);
    },
    onError: (err) => {
      setError(getPlainErrorMessage(err));
    },
  });

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    if (file && file.size > 5 * 1024 * 1024) {
      setError("Scan file must be 5 MB or smaller.");
      setScanFile(null);
      return;
    }
    setError(null);
    setScanFile(file);
  };

  const canSubmit =
    !signMutation.isPending &&
    (!requiresGuardian ||
      (guardianName.trim().length > 0 &&
        guardianRelationship.trim().length > 0 &&
        guardianPhone.trim().length > 0));

  return (
    <Modal open={open} onOpenChange={onOpenChange}>
      <ModalContent
        title="Mark insurance form as signed"
        description={
          formNumber || patientName
            ? `${formNumber ?? `Visit #${visitId}`}${patientName ? ` · ${patientName}` : ""}`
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

        <div className="flex flex-col gap-md">
          {patientIsMinor ? (
            <div className="rounded border border-status-pending-border bg-status-pending-bg px-md py-sm font-caption text-caption text-status-pending-text">
              This patient is under {patientAdultAge} years old on the visit date. A parent or legal
              guardian must sign the form.
            </div>
          ) : (
            <FormField label="Signed by" htmlFor="ivf-signer-type" required>
              <Select
                value={signerType}
                onValueChange={(v) => setSignerType(v as "patient" | "guardian")}
              >
                <SelectTrigger id="ivf-signer-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="patient">Patient</SelectItem>
                  <SelectItem value="guardian">Parent / Legal guardian</SelectItem>
                </SelectContent>
              </Select>
            </FormField>
          )}

          {requiresGuardian ? (
            <div className="flex flex-col gap-md rounded border border-border bg-surface-subtle/50 p-md">
              <FormField label="Guardian full name" htmlFor="ivf-g-name" required>
                <Input
                  id="ivf-g-name"
                  value={guardianName}
                  onChange={(e) => setGuardianName(e.target.value)}
                  placeholder="e.g. Namukasa Grace"
                />
              </FormField>
              <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
                <FormField label="Relationship to patient" htmlFor="ivf-g-rel" required>
                  <Input
                    id="ivf-g-rel"
                    value={guardianRelationship}
                    onChange={(e) => setGuardianRelationship(e.target.value)}
                    placeholder="e.g. Mother, Father, Guardian"
                  />
                </FormField>
                <FormField
                  label="Guardian phone"
                  htmlFor="ivf-g-phone"
                  required
                  hint="Ugandan mobile number (e.g. 0772 123 456)"
                >
                  <Input
                    id="ivf-g-phone"
                    value={guardianPhone}
                    onChange={(e) => setGuardianPhone(e.target.value)}
                    placeholder="+256 772 123 456"
                  />
                </FormField>
              </div>
            </div>
          ) : null}

          <FormField
            label="Date signed"
            htmlFor="ivf-signed-date"
            required
            hint="Cannot be in the future (Kampala time)."
          >
            <DatePicker
              id="ivf-signed-date"
              value={signedDate}
              onChange={setSignedDate}
              max={getClinicNowParts().date}
            />
          </FormField>

          <FormField
            label="Signed form scan (optional)"
            htmlFor="ivf-scan"
            hint="JPG, PNG or PDF, maximum 5 MB. Stored privately."
          >
            <div className="flex items-center gap-sm">
              <Input
                id="ivf-scan"
                type="file"
                accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
                onChange={handleFileChange}
              />
              {scanFile ? (
                <span className="inline-flex items-center gap-xs font-caption text-caption text-text-secondary">
                  <Upload className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  {Math.max(1, Math.round(scanFile.size / 1024))} KB
                </span>
              ) : null}
            </div>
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
            onClick={() => signMutation.mutate()}
          >
            {signMutation.isPending ? "Saving..." : "Confirm signed"}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}

export interface InsuranceVisitFormCardProps {
  visitId: number;
  patientName?: string;
  initialSummary?: InsuranceVisitFormSummary | null;
}

export function InsuranceVisitFormCard({
  visitId,
  patientName,
  initialSummary,
}: InsuranceVisitFormCardProps) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const canRead =
    user?.role === "admin" || user?.role === "receptionist" || user?.role === "accountant";
  const canSign = user?.role === "admin" || user?.role === "receptionist";
  const isAdmin = user?.role === "admin";

  const [signOpen, setSignOpen] = React.useState(false);
  const [voidOpen, setVoidOpen] = React.useState(false);
  const [voidReason, setVoidReason] = React.useState("");

  const formQuery = useQuery({
    queryKey: ["visits", "insurance-form", visitId],
    queryFn: () => billingApi.getVisitInsuranceForm(visitId),
    enabled: canRead && Number.isFinite(visitId) && visitId > 0,
    initialData: initialSummary ? { data: initialSummary } : undefined,
  });

  const voidMutation = useMutation({
    mutationFn: () => billingApi.voidInsuranceForm(visitId, voidReason.trim()),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["visits"] });
      queryClient.invalidateQueries({ queryKey: ["insurance-forms"] });
      setVoidOpen(false);
      setVoidReason("");
      toast({
        variant: "info",
        title: "Insurance visit form voided",
        description: "You can now print a fresh form for this visit.",
      });
    },
    onError: (err) => {
      toast({
        variant: "error",
        title: "Could not void form",
        description: getPlainErrorMessage(err),
      });
    },
  });

  const summary = formQuery.data?.data ?? initialSummary ?? null;
  if (!canRead || !summary || !summary.needed) {
    return null;
  }

  const form = summary.form;

  return (
    <Card>
      <CardHeader className="flex-wrap gap-sm">
        <div className="flex items-center gap-sm">
          <FileCheck2 className="h-4 w-4 text-primary" strokeWidth={1.75} aria-hidden="true" />
          <CardTitle>Insurance visit form</CardTitle>
        </div>
        {insuranceFormStatusBadge(summary.form_status)}
      </CardHeader>
      <CardContent className="flex flex-col gap-md">
        {summary.bill_changed_since_print ? (
          <div
            role="alert"
            className="flex items-start gap-sm rounded border border-status-pending-border bg-status-pending-bg px-md py-sm font-body text-body-md text-status-pending-text"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>
              The bill changed after this form was printed. Print it again before marking it as signed.
            </span>
          </div>
        ) : null}

        {form ? (
          <div className="flex flex-col gap-xs font-body text-body-md text-text-secondary">
            <div className="flex flex-wrap items-center gap-md">
              <span className="font-medium tabular-nums text-text-primary">{form.form_number}</span>
              {form.generated_at ? (
                <span className="font-caption text-caption">
                  Printed {formatDateTime(form.generated_at)}
                  {form.generated_by_name ? ` by ${form.generated_by_name}` : ""}
                </span>
              ) : null}
            </div>
            {form.status === "signed" ? (
              <div className="flex flex-wrap items-center gap-sm font-caption text-caption text-status-paid-text">
                <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>
                  Signed by{" "}
                  {form.signer_type === "guardian"
                    ? `${form.guardian_name} (${form.guardian_relationship})`
                    : "patient"}
                  {form.signed_at ? ` on ${formatDateTime(form.signed_at)}` : ""}
                  {form.signature_received_by_name
                    ? ` · Received by ${form.signature_received_by_name}`
                    : ""}
                </span>
              </div>
            ) : (
              <span className="font-caption text-caption">
                Have the {summary.patient_is_minor ? "parent or guardian" : "patient"} sign the printed
                form, then mark it as signed below.
              </span>
            )}
          </div>
        ) : (
          <p className="font-body text-body-md text-text-secondary">
            Print the A4 Insurance Visit Form for the{" "}
            {summary.patient_is_minor ? "parent or guardian" : "patient"} to sign. Missing signatures
            do not block visit completion, but signed forms are needed before submitting claims.
          </p>
        )}

        <div className="flex flex-wrap items-center gap-sm">
          <Button
            type="button"
            variant={summary.form_status === "not_printed" || summary.bill_changed_since_print ? "primary" : "secondary"}
            size="sm"
            asChild
            onClick={() => {
              setTimeout(() => {
                queryClient.invalidateQueries({ queryKey: ["visits", "insurance-form", visitId] });
                queryClient.invalidateQueries({ queryKey: ["visits", "bill", visitId] });
                queryClient.invalidateQueries({ queryKey: ["insurance-forms"] });
              }, 800);
            }}
          >
            <a
              href={`${API_BASE}/visits/${visitId}/insurance-form/pdf`}
              target="_blank"
              rel="noopener"
            >
              <Printer className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>
                {summary.form_status === "signed"
                  ? "Print signed copy"
                  : summary.bill_changed_since_print
                    ? "Reprint insurance form"
                    : "Print insurance form"}
              </span>
            </a>
          </Button>

          {canSign && summary.form_status === "pending_signature" && !summary.bill_changed_since_print ? (
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => setSignOpen(true)}
            >
              <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>Mark as signed</span>
            </Button>
          ) : null}

          {form?.has_scan ? (
            <Button type="button" variant="secondary" size="sm" asChild>
              <a
                href={`${API_BASE}/insurance-forms/${form.id}/scan`}
                target="_blank"
                rel="noopener"
              >
                <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>View scan</span>
              </a>
            </Button>
          ) : null}

          {isAdmin && form && (form.status === "signed" || form.status === "pending_signature") ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setVoidReason("");
                setVoidOpen(true);
              }}
            >
              <Ban className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>Void form</span>
            </Button>
          ) : null}
        </div>

        <MarkFormSignedModal
          open={signOpen}
          onOpenChange={setSignOpen}
          visitId={visitId}
          patientName={patientName}
          formNumber={form?.form_number}
          patientIsMinor={summary.patient_is_minor}
          patientAdultAge={summary.patient_adult_age}
        />

        <Modal open={voidOpen} onOpenChange={setVoidOpen}>
          <ModalContent
            title={`Void ${form?.form_number ?? "insurance form"}?`}
            description="Voiding preserves this record in the audit trail and allows printing a fresh insurance visit form."
          >
            <FormField label="Reason for voiding" htmlFor="ivf-void-reason" required>
              <Textarea
                id="ivf-void-reason"
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
                placeholder="e.g. Wrong guardian name recorded"
              />
            </FormField>
            <ModalFooter>
              <Button type="button" variant="secondary" onClick={() => setVoidOpen(false)}>
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={voidReason.trim().length < 3 || voidMutation.isPending}
                onClick={() => voidMutation.mutate()}
              >
                {voidMutation.isPending ? "Voiding..." : "Void form"}
              </Button>
            </ModalFooter>
          </ModalContent>
        </Modal>
      </CardContent>
    </Card>
  );
}
