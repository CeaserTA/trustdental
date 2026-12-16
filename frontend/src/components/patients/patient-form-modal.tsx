import * as React from "react";
import { Link } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertTriangle, ExternalLink } from "lucide-react";
import { patientsApi, type DuplicateMatch, type Patient, type RegistrationSource } from "@/api";
import { getFieldErrors, getPlainErrorMessage } from "@/lib/api-errors";
import { patientFormSchema, type PatientFormValues } from "@/lib/patient-schemas";
import { normalizeUgandaPhone } from "@/lib/phone-validation";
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

export interface PatientFormModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  patient?: Patient | null;
  onSaved?: (saved: Patient) => void;
}

export function PatientFormModal({
  open,
  onOpenChange,
  patient,
  onSaved,
}: PatientFormModalProps) {
  const isEdit = Boolean(patient);
  const { toast } = useToast();
  const [serverError, setServerError] = React.useState<string | null>(null);
  const [duplicates, setDuplicates] = React.useState<DuplicateMatch[]>([]);

  const form = useForm<PatientFormValues>({
    resolver: zodResolver(patientFormSchema),
    defaultValues: {
      first_name: "",
      last_name: "",
      date_of_birth: "",
      gender: "female",
      phone: "+256 ",
      alternative_phone: "",
      email: "",
      address: "",
      district: "",
      occupation: "",
      national_id: "",
      notes: "",
      registration_source: "walk_in",
    },
  });

  React.useEffect(() => {
    if (open) {
      if (patient) {
        form.reset({
          first_name: patient.first_name,
          last_name: patient.last_name,
          date_of_birth: patient.date_of_birth,
          gender: patient.gender,
          phone: patient.phone,
          alternative_phone: patient.alternative_phone ?? "",
          email: patient.email ?? "",
          address: patient.address ?? "",
          district: patient.district ?? "",
          occupation: patient.occupation ?? "",
          national_id: patient.national_id ?? "",
          notes: patient.notes ?? "",
          registration_source: patient.registration_source ?? "walk_in",
        });
      } else {
        form.reset({
          first_name: "",
          last_name: "",
          date_of_birth: "",
          gender: "female",
          phone: "+256 ",
          alternative_phone: "",
          email: "",
          address: "",
          district: "",
          occupation: "",
          national_id: "",
          notes: "",
          registration_source: "walk_in",
        });
      }
      setServerError(null);
      setDuplicates([]);
    }
  }, [open, patient, form]);

  const watchFirst = form.watch("first_name");
  const watchLast = form.watch("last_name");
  const watchPhone = form.watch("phone");

  // Live duplicate check on registration
  React.useEffect(() => {
    if (!open || isEdit) return;
    const phoneDigits = (watchPhone ?? "").replace(/\D/g, "");
    const hasPhone = phoneDigits.length >= 9;
    const hasName = (watchFirst ?? "").trim().length >= 2 && (watchLast ?? "").trim().length >= 2;

    if (!hasPhone && !hasName) {
      setDuplicates([]);
      return;
    }

    const timer = setTimeout(async () => {
      try {
        const res = await patientsApi.checkDuplicate({
          first_name: watchFirst ?? "",
          last_name: watchLast ?? "",
          phone: watchPhone ?? "",
        });
        setDuplicates(res.matches ?? []);
      } catch {
        // Ignore transient check errors
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [open, isEdit, watchFirst, watchLast, watchPhone]);

  const onSubmit = async (values: PatientFormValues) => {
    setServerError(null);
    const payload = {
      first_name: values.first_name,
      last_name: values.last_name,
      date_of_birth: values.date_of_birth,
      gender: values.gender,
      phone: normalizeUgandaPhone(values.phone),
      alternative_phone: values.alternative_phone ? normalizeUgandaPhone(values.alternative_phone) : null,
      email: values.email || null,
      address: values.address || null,
      district: values.district || null,
      occupation: values.occupation || null,
      national_id: values.national_id || null,
      notes: values.notes || null,
      registration_source: values.registration_source ?? "walk_in",
    };

    try {
      const res = isEdit && patient
        ? await patientsApi.update(patient.id, payload)
        : await patientsApi.create(payload);

      toast({
        variant: "success",
        title: isEdit ? "Patient details updated" : "Patient registered",
        description: isEdit
          ? `${res.data.full_name} (${res.data.patient_number}) saved.`
          : `${res.data.full_name} was assigned patient number ${res.data.patient_number}.`,
      });
      onOpenChange(false);
      onSaved?.(res.data);
    } catch (err) {
      const fields = getFieldErrors(err);
      Object.entries(fields).forEach(([field, message]) => {
        if (field in values) {
          form.setError(field as keyof PatientFormValues, { message });
        }
      });
      setServerError(getPlainErrorMessage(err));
    }
  };

  return (
    <Modal open={open} onOpenChange={onOpenChange}>
      <ModalContent
        title={isEdit ? `Edit ${patient?.full_name ?? "patient"}` : "Register patient"}
        description={
          isEdit
            ? "Update patient demographics and contact information."
            : "Only fields marked * are required. Additional details can be added later."
        }
        className="max-h-[90vh] max-w-2xl overflow-y-auto"
      >
        {serverError ? (
          <div
            role="alert"
            className="mb-lg rounded border border-alert-danger-border bg-alert-danger-bg px-md py-sm font-body text-body-md text-alert-danger-text"
          >
            {serverError}
          </div>
        ) : null}

        {!isEdit && duplicates.length > 0 ? (
          <div
            role="status"
            className="mb-lg flex flex-col gap-sm rounded border border-status-pending-border bg-status-pending-bg p-md text-status-pending-text"
          >
            <div className="flex items-center gap-sm font-body text-body-semibold">
              <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>Possible duplicate patient found</span>
            </div>
            <p className="font-caption text-caption">
              Check if this patient is already registered before creating a new record:
            </p>
            <ul className="flex flex-col gap-xs">
              {duplicates.map((match) => (
                <li
                  key={match.id}
                  className="flex flex-wrap items-center justify-between gap-sm rounded-sm border border-status-pending-border bg-surface px-md py-xs text-text-primary"
                >
                  <div className="flex flex-wrap items-center gap-sm font-body text-body-md">
                    <span className="font-body text-body-medium">{match.full_name}</span>
                    <span className="font-caption text-caption tabular-nums text-text-secondary">
                      {match.patient_number} · {match.phone}
                    </span>
                    <span className="font-caption text-caption text-status-pending-text">
                      ({match.reason})
                    </span>
                  </div>
                  <Link
                    to={`/patients/${match.id}`}
                    onClick={() => onOpenChange(false)}
                    className="inline-flex items-center gap-xs font-label text-label-sm text-primary hover:underline"
                  >
                    <span>Open record</span>
                    <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-md" noValidate>
          <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
            <FormField
              label="Surname"
              htmlFor="pf-last"
              required
              error={form.formState.errors.last_name?.message}
            >
              <Input
                id="pf-last"
                placeholder="e.g. Namukasa"
                error={Boolean(form.formState.errors.last_name)}
                {...form.register("last_name")}
              />
            </FormField>

            <FormField
              label="First name"
              htmlFor="pf-first"
              required
              error={form.formState.errors.first_name?.message}
            >
              <Input
                id="pf-first"
                placeholder="e.g. Grace"
                error={Boolean(form.formState.errors.first_name)}
                {...form.register("first_name")}
              />
            </FormField>

            <FormField
              label="Phone number"
              htmlFor="pf-phone"
              required
              error={form.formState.errors.phone?.message}
            >
              <Input
                id="pf-phone"
                placeholder="+256 772 123 456"
                error={Boolean(form.formState.errors.phone)}
                {...form.register("phone")}
              />
            </FormField>

            <FormField
              label="Alternative phone"
              htmlFor="pf-alt-phone"
              error={form.formState.errors.alternative_phone?.message}
            >
              <Input
                id="pf-alt-phone"
                placeholder="Optional"
                {...form.register("alternative_phone")}
              />
            </FormField>

            <FormField
              label="Date of birth"
              htmlFor="pf-dob"
              required
              error={form.formState.errors.date_of_birth?.message}
            >
              <DatePicker
                id="pf-dob"
                value={form.watch("date_of_birth")}
                onChange={(val) =>
                  form.setValue("date_of_birth", val, { shouldValidate: true })
                }
                error={Boolean(form.formState.errors.date_of_birth)}
              />
            </FormField>

            <FormField
              label="Gender"
              htmlFor="pf-gender"
              required
              error={form.formState.errors.gender?.message}
            >
              <Select
                value={form.watch("gender")}
                onValueChange={(val) =>
                  form.setValue("gender", val as "male" | "female" | "other", {
                    shouldValidate: true,
                  })
                }
              >
                <SelectTrigger id="pf-gender" error={Boolean(form.formState.errors.gender)}>
                  <SelectValue placeholder="Select gender" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="female">Female</SelectItem>
                  <SelectItem value="male">Male</SelectItem>
                  <SelectItem value="other">Other</SelectItem>
                </SelectContent>
              </Select>
            </FormField>

            <FormField
              label="Email address"
              htmlFor="pf-email"
              error={form.formState.errors.email?.message}
            >
              <Input
                id="pf-email"
                type="email"
                placeholder="Optional"
                error={Boolean(form.formState.errors.email)}
                {...form.register("email")}
              />
            </FormField>

            <FormField label="National ID (NIN)" htmlFor="pf-nin">
              <Input id="pf-nin" placeholder="Optional" {...form.register("national_id")} />
            </FormField>

            <FormField label="Occupation" htmlFor="pf-occ">
              <Input id="pf-occ" placeholder="Optional" {...form.register("occupation")} />
            </FormField>

            <FormField label="District" htmlFor="pf-district">
              <Input
                id="pf-district"
                placeholder="e.g. Mbarara, Bushenyi, Ntungamo"
                {...form.register("district")}
              />
            </FormField>

            <FormField label="Address" htmlFor="pf-address">
              <Input
                id="pf-address"
                placeholder="e.g. High Street, Mbarara"
                {...form.register("address")}
              />
            </FormField>

            <FormField label="Registration source" htmlFor="pf-source">
              <Select
                value={form.watch("registration_source") ?? "walk_in"}
                onValueChange={(val) =>
                  form.setValue("registration_source", val as RegistrationSource, {
                    shouldValidate: true,
                  })
                }
              >
                <SelectTrigger id="pf-source">
                  <SelectValue placeholder="Walk-in" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="walk_in">Walk-in</SelectItem>
                  <SelectItem value="website">Website</SelectItem>
                  <SelectItem value="other">Other</SelectItem>
                </SelectContent>
              </Select>
            </FormField>
          </div>

          <FormField label="Registration notes" htmlFor="pf-notes">
            <Textarea
              id="pf-notes"
              placeholder="Optional administrative notes (e.g. preferred appointment time)"
              {...form.register("notes")}
            />
          </FormField>

          <ModalFooter>
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={form.formState.isSubmitting}>
              {form.formState.isSubmitting
                ? "Saving..."
                : isEdit
                  ? "Save changes"
                  : "Register patient"}
            </Button>
          </ModalFooter>
        </form>
      </ModalContent>
    </Modal>
  );
}
