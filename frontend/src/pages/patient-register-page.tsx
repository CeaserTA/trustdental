import * as React from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertTriangle, ArrowLeft, ExternalLink, UserPlus } from "lucide-react";
import { patientsApi, type DuplicateMatch, type RegistrationSource } from "@/api";
import { getFieldErrors, getPlainErrorMessage } from "@/lib/api-errors";
import { patientFormSchema, type PatientFormValues } from "@/lib/patient-schemas";
import { normalizeUgandaPhone } from "@/lib/phone-validation";
import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { DatePicker } from "@/components/ui/date-picker";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";

const UGANDA_DISTRICTS = [
  "Kampala",
  "Wakiso",
  "Mukono",
  "Mpigi",
  "Luweero",
  "Jinja",
  "Mbale",
  "Gulu",
  "Lira",
  "Mbarara",
  "Masaka",
  "Kabarole",
  "Hoima",
  "Arua",
  "Soroti",
  "Tororo",
  "Iganga",
  "Kabale",
  "Kasese",
  "Bushenyi",
  "Ntungamo",
  "Mityana",
  "Mubende",
  "Kayunga",
  "Buikwe",
];

export function PatientRegisterPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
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

  const watchFirst = form.watch("first_name");
  const watchLast = form.watch("last_name");
  const watchPhone = form.watch("phone");

  // Live duplicate check while typing name or phone
  React.useEffect(() => {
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
  }, [watchFirst, watchLast, watchPhone]);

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
      const res = await patientsApi.create(payload);
      await queryClient.invalidateQueries({ queryKey: ["patients"] });

      toast({
        variant: "success",
        title: "Patient registered",
        description: `${res.data.full_name} was assigned patient number ${res.data.patient_number}.`,
      });
      navigate(`/patients/${res.data.id}`);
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
    <div className="mx-auto flex max-w-4xl flex-col gap-lg">
      <PageHeader
        title="Register patient"
        description="Only fields marked * are required. Additional details can be updated anytime."
        actions={
          <Button variant="secondary" asChild>
            <Link to="/patients">
              <ArrowLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              <span>Back to patients</span>
            </Link>
          </Button>
        }
      />

      {serverError ? (
        <div
          role="alert"
          className="rounded border border-alert-danger-border bg-alert-danger-bg px-md py-sm font-body text-body-md text-alert-danger-text"
        >
          {serverError}
        </div>
      ) : null}

      {duplicates.length > 0 ? (
        <div
          role="status"
          className="flex flex-col gap-sm rounded border border-status-pending-border bg-status-pending-bg p-md text-status-pending-text"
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

      <Card>
        <CardContent className="p-lg">
          <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-lg" noValidate>
            <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
              <FormField
                label="Surname"
                htmlFor="pr-last"
                required
                error={form.formState.errors.last_name?.message}
              >
                <Input
                  id="pr-last"
                  placeholder="e.g. Namukasa"
                  error={Boolean(form.formState.errors.last_name)}
                  {...form.register("last_name")}
                />
              </FormField>

              <FormField
                label="First name"
                htmlFor="pr-first"
                required
                error={form.formState.errors.first_name?.message}
              >
                <Input
                  id="pr-first"
                  placeholder="e.g. Grace"
                  error={Boolean(form.formState.errors.first_name)}
                  {...form.register("first_name")}
                />
              </FormField>

              <FormField
                label="Phone number"
                htmlFor="pr-phone"
                required
                error={form.formState.errors.phone?.message}
              >
                <Input
                  id="pr-phone"
                  placeholder="+256 772 123 456"
                  error={Boolean(form.formState.errors.phone)}
                  {...form.register("phone")}
                />
              </FormField>

              <FormField
                label="Alternative phone"
                htmlFor="pr-alt-phone"
                error={form.formState.errors.alternative_phone?.message}
              >
                <Input
                  id="pr-alt-phone"
                  placeholder="Optional"
                  {...form.register("alternative_phone")}
                />
              </FormField>

              <FormField
                label="Date of birth"
                htmlFor="pr-dob"
                required
                error={form.formState.errors.date_of_birth?.message}
              >
                <DatePicker
                  id="pr-dob"
                  value={form.watch("date_of_birth")}
                  onChange={(val) =>
                    form.setValue("date_of_birth", val, { shouldValidate: true })
                  }
                  error={Boolean(form.formState.errors.date_of_birth)}
                />
              </FormField>

              <FormField
                label="Gender"
                htmlFor="pr-gender"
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
                  <SelectTrigger id="pr-gender" error={Boolean(form.formState.errors.gender)}>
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
                label="District"
                htmlFor="pr-district"
                error={form.formState.errors.district?.message}
              >
                <Input
                  id="pr-district"
                  list="uganda-districts-list"
                  placeholder="e.g. Mbarara, Bushenyi, Ntungamo"
                  {...form.register("district")}
                />
                <datalist id="uganda-districts-list">
                  {UGANDA_DISTRICTS.map((d) => (
                    <option key={d} value={d} />
                  ))}
                </datalist>
              </FormField>

              <FormField label="Address" htmlFor="pr-address">
                <Input
                  id="pr-address"
                  placeholder="e.g. Plot 18, Ntinda Road"
                  {...form.register("address")}
                />
              </FormField>

              <FormField
                label="Email address"
                htmlFor="pr-email"
                error={form.formState.errors.email?.message}
              >
                <Input
                  id="pr-email"
                  type="email"
                  placeholder="Optional"
                  error={Boolean(form.formState.errors.email)}
                  {...form.register("email")}
                />
              </FormField>

              <FormField label="National ID (NIN)" htmlFor="pr-nin">
                <Input id="pr-nin" placeholder="Optional" {...form.register("national_id")} />
              </FormField>

              <FormField label="Occupation" htmlFor="pr-occ">
                <Input id="pr-occ" placeholder="Optional" {...form.register("occupation")} />
              </FormField>

              <FormField label="Registration source" htmlFor="pr-source">
                <Select
                  value={form.watch("registration_source") ?? "walk_in"}
                  onValueChange={(val) =>
                    form.setValue("registration_source", val as RegistrationSource, {
                      shouldValidate: true,
                    })
                  }
                >
                  <SelectTrigger id="pr-source">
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

            <FormField label="Registration notes" htmlFor="pr-notes">
              <Textarea
                id="pr-notes"
                placeholder="Optional administrative notes (e.g. preferred appointment time)"
                {...form.register("notes")}
              />
            </FormField>

            <div className="flex flex-wrap items-center justify-end gap-sm border-t border-border-subtle pt-md">
              <Button type="button" variant="secondary" asChild>
                <Link to="/patients">Cancel</Link>
              </Button>
              <Button type="submit" disabled={form.formState.isSubmitting}>
                <UserPlus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>{form.formState.isSubmitting ? "Registering..." : "Register patient"}</span>
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
