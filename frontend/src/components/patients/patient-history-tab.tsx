import * as React from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Lock } from "lucide-react";
import { patientsApi, type DentalHistory, type MedicalHistory } from "@/api";
import { getPlainErrorMessage } from "@/lib/api-errors";
import { formatDateTime } from "@/lib/formatters";
import {
  dentalHistorySchema,
  medicalHistorySchema,
  type DentalHistoryFormValues,
  type MedicalHistoryFormValues,
} from "@/lib/patient-schemas";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DatePicker } from "@/components/ui/date-picker";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";

export interface PatientHistoryTabProps {
  patientId: number;
  medicalHistory: MedicalHistory | null | undefined;
  dentalHistory: DentalHistory | null | undefined;
  canEdit: boolean;
  onUpdated: () => void;
}

export function PatientHistoryTab({
  patientId,
  medicalHistory,
  dentalHistory,
  canEdit,
  onUpdated,
}: PatientHistoryTabProps) {
  const { toast } = useToast();
  const [medError, setMedError] = React.useState<string | null>(null);
  const [dentalError, setDentalError] = React.useState<string | null>(null);

  const medForm = useForm<MedicalHistoryFormValues>({
    resolver: zodResolver(medicalHistorySchema),
    defaultValues: {
      allergies: medicalHistory?.allergies ?? "",
      current_medications: medicalHistory?.current_medications ?? "",
      chronic_conditions: medicalHistory?.chronic_conditions ?? "",
      previous_surgeries: medicalHistory?.previous_surgeries ?? "",
      is_pregnant: medicalHistory?.is_pregnant ?? false,
      smoker: medicalHistory?.smoker ?? false,
      other_notes: medicalHistory?.other_notes ?? "",
    },
  });

  const dentalForm = useForm<DentalHistoryFormValues>({
    resolver: zodResolver(dentalHistorySchema),
    defaultValues: {
      last_dental_visit: dentalHistory?.last_dental_visit ?? "",
      chief_complaint_at_registration: dentalHistory?.chief_complaint_at_registration ?? "",
      previous_treatments: dentalHistory?.previous_treatments ?? "",
      habits: dentalHistory?.habits ?? "",
      notes: dentalHistory?.notes ?? "",
    },
  });

  React.useEffect(() => {
    medForm.reset({
      allergies: medicalHistory?.allergies ?? "",
      current_medications: medicalHistory?.current_medications ?? "",
      chronic_conditions: medicalHistory?.chronic_conditions ?? "",
      previous_surgeries: medicalHistory?.previous_surgeries ?? "",
      is_pregnant: medicalHistory?.is_pregnant ?? false,
      smoker: medicalHistory?.smoker ?? false,
      other_notes: medicalHistory?.other_notes ?? "",
    });
  }, [medicalHistory, medForm]);

  React.useEffect(() => {
    dentalForm.reset({
      last_dental_visit: dentalHistory?.last_dental_visit ?? "",
      chief_complaint_at_registration: dentalHistory?.chief_complaint_at_registration ?? "",
      previous_treatments: dentalHistory?.previous_treatments ?? "",
      habits: dentalHistory?.habits ?? "",
      notes: dentalHistory?.notes ?? "",
    });
  }, [dentalHistory, dentalForm]);

  const onSaveMedical = async (values: MedicalHistoryFormValues) => {
    setMedError(null);
    try {
      await patientsApi.updateMedicalHistory(patientId, {
        allergies: values.allergies || null,
        current_medications: values.current_medications || null,
        chronic_conditions: values.chronic_conditions || null,
        previous_surgeries: values.previous_surgeries || null,
        is_pregnant: values.is_pregnant,
        smoker: values.smoker,
        other_notes: values.other_notes || null,
      });
      toast({
        variant: "success",
        title: "Medical history saved",
        description: "Allergies and clinical flags have been updated on the patient record.",
      });
      onUpdated();
    } catch (err) {
      setMedError(getPlainErrorMessage(err));
    }
  };

  const onSaveDental = async (values: DentalHistoryFormValues) => {
    setDentalError(null);
    try {
      await patientsApi.updateDentalHistory(patientId, {
        last_dental_visit: values.last_dental_visit || null,
        chief_complaint_at_registration: values.chief_complaint_at_registration || null,
        previous_treatments: values.previous_treatments || null,
        habits: values.habits || null,
        notes: values.notes || null,
      });
      toast({
        variant: "success",
        title: "Dental history saved",
        description: "Patient dental history has been updated.",
      });
      onUpdated();
    } catch (err) {
      setDentalError(getPlainErrorMessage(err));
    }
  };

  return (
    <div className="flex flex-col gap-xl">
      {!canEdit ? (
        <div className="flex items-center gap-sm rounded border border-border bg-surface-subtle px-lg py-md font-body text-body-md text-text-secondary">
          <Lock className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span>Read-only view. Only Dentists and Admins can edit medical and dental history.</span>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-xl lg:grid-cols-2 items-start">
        {/* Medical history card */}
        <Card>
          <CardHeader>
            <div className="flex flex-col gap-xs">
              <CardTitle>Medical history</CardTitle>
              {medicalHistory?.updated_at ? (
                <span className="font-caption text-caption text-text-muted">
                  Last updated {formatDateTime(medicalHistory.updated_at)}
                  {medicalHistory.updated_by_name ? ` by ${medicalHistory.updated_by_name}` : ""}
                </span>
              ) : null}
            </div>
          </CardHeader>
          <CardContent>
            {medError ? (
              <div
                role="alert"
                className="mb-lg rounded border border-alert-danger-border bg-alert-danger-bg px-md py-sm font-body text-body-md text-alert-danger-text"
              >
                {medError}
              </div>
            ) : null}

            <form
              onSubmit={medForm.handleSubmit(onSaveMedical)}
              className="flex flex-col gap-md"
              noValidate
            >
              <FormField
                label="Allergies"
                htmlFor="mh-allergies"
                hint="Shown in red at the top of the patient record."
              >
                <Input
                  id="mh-allergies"
                  placeholder="e.g. Penicillin, Latex (leave blank if none)"
                  disabled={!canEdit}
                  {...medForm.register("allergies")}
                />
              </FormField>

              <FormField
                label="Chronic / serious conditions"
                htmlFor="mh-chronic"
                hint="Highlighted at the top of the patient record."
              >
                <Input
                  id="mh-chronic"
                  placeholder="e.g. Hypertension, Type 2 Diabetes, Asthma"
                  disabled={!canEdit}
                  {...medForm.register("chronic_conditions")}
                />
              </FormField>

              <FormField label="Current medications" htmlFor="mh-meds">
                <Input
                  id="mh-meds"
                  placeholder="List active prescriptions or blood thinners"
                  disabled={!canEdit}
                  {...medForm.register("current_medications")}
                />
              </FormField>

              <FormField label="Previous surgeries" htmlFor="mh-surg">
                <Input
                  id="mh-surg"
                  placeholder="Optional"
                  disabled={!canEdit}
                  {...medForm.register("previous_surgeries")}
                />
              </FormField>

              <div className="flex flex-wrap items-center gap-xl py-xs">
                <label className="inline-flex items-center gap-sm font-body text-body-md text-text-primary">
                  <input
                    type="checkbox"
                    disabled={!canEdit}
                    className="h-4 w-4 rounded-sm border-border text-primary focus:ring-primary"
                    {...medForm.register("is_pregnant")}
                  />
                  <span>Pregnant</span>
                </label>

                <label className="inline-flex items-center gap-sm font-body text-body-md text-text-primary">
                  <input
                    type="checkbox"
                    disabled={!canEdit}
                    className="h-4 w-4 rounded-sm border-border text-primary focus:ring-primary"
                    {...medForm.register("smoker")}
                  />
                  <span>Smoker</span>
                </label>
              </div>

              <FormField label="Other medical notes" htmlFor="mh-notes">
                <Textarea
                  id="mh-notes"
                  placeholder="Additional clinical precautions or history"
                  disabled={!canEdit}
                  {...medForm.register("other_notes")}
                />
              </FormField>

              {canEdit ? (
                <div className="flex items-center justify-end gap-sm border-t border-border pt-lg">
                  <Button type="button" variant="secondary" onClick={() => medForm.reset()}>
                    Cancel
                  </Button>
                  <Button type="submit" disabled={medForm.formState.isSubmitting}>
                    {medForm.formState.isSubmitting ? "Saving..." : "Save medical history"}
                  </Button>
                </div>
              ) : null}
            </form>
          </CardContent>
        </Card>

        {/* Dental history card */}
        <Card>
          <CardHeader>
            <div className="flex flex-col gap-xs">
              <CardTitle>Dental history</CardTitle>
              {dentalHistory?.updated_at ? (
                <span className="font-caption text-caption text-text-muted">
                  Last updated {formatDateTime(dentalHistory.updated_at)}
                </span>
              ) : null}
            </div>
          </CardHeader>
          <CardContent>
            {dentalError ? (
              <div
                role="alert"
                className="mb-lg rounded border border-alert-danger-border bg-alert-danger-bg px-md py-sm font-body text-body-md text-alert-danger-text"
              >
                {dentalError}
              </div>
            ) : null}

            <form
              onSubmit={dentalForm.handleSubmit(onSaveDental)}
              className="flex flex-col gap-md"
              noValidate
            >
              <FormField label="Last dental visit" htmlFor="dh-last">
                <DatePicker
                  id="dh-last"
                  value={dentalForm.watch("last_dental_visit") ?? ""}
                  onChange={(v) => dentalForm.setValue("last_dental_visit", v)}
                  disabled={!canEdit}
                />
              </FormField>

              <FormField label="Chief complaint at registration" htmlFor="dh-complaint">
                <Input
                  id="dh-complaint"
                  placeholder="e.g. Sensitivity on lower left molar"
                  disabled={!canEdit}
                  {...dentalForm.register("chief_complaint_at_registration")}
                />
              </FormField>

              <FormField label="Previous dental treatments" htmlFor="dh-prev">
                <Textarea
                  id="dh-prev"
                  placeholder="Extractions, fillings, root canals, crowns, orthodontics"
                  disabled={!canEdit}
                  {...dentalForm.register("previous_treatments")}
                />
              </FormField>

              <FormField label="Oral hygiene & habits" htmlFor="dh-habits">
                <Input
                  id="dh-habits"
                  placeholder="e.g. Brushes twice daily, night-time clenching"
                  disabled={!canEdit}
                  {...dentalForm.register("habits")}
                />
              </FormField>

              <FormField label="Dental notes" htmlFor="dh-notes">
                <Textarea
                  id="dh-notes"
                  placeholder="Additional dental observations"
                  disabled={!canEdit}
                  {...dentalForm.register("notes")}
                />
              </FormField>

              {canEdit ? (
                <div className="flex items-center justify-end gap-sm border-t border-border pt-lg">
                  <Button type="button" variant="secondary" onClick={() => dentalForm.reset()}>
                    Cancel
                  </Button>
                  <Button type="submit" disabled={dentalForm.formState.isSubmitting}>
                    {dentalForm.formState.isSubmitting ? "Saving..." : "Save dental history"}
                  </Button>
                </div>
              ) : null}
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
