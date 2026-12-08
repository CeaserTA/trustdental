import * as React from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { patientsApi, type EmergencyContact } from "@/api";
import { getPlainErrorMessage } from "@/lib/api-errors";
import {
  emergencyContactSchema,
  type EmergencyContactFormValues,
} from "@/lib/patient-schemas";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Modal, ModalContent, ModalFooter } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";

export interface EmergencyContactModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  patientId: number;
  contact?: EmergencyContact | null;
  onSaved: () => void;
}

export function EmergencyContactModal({
  open,
  onOpenChange,
  patientId,
  contact,
  onSaved,
}: EmergencyContactModalProps) {
  const isEdit = Boolean(contact);
  const { toast } = useToast();
  const [serverError, setServerError] = React.useState<string | null>(null);

  const form = useForm<EmergencyContactFormValues>({
    resolver: zodResolver(emergencyContactSchema),
    defaultValues: { name: "", relationship: "", phone: "+256 " },
  });

  React.useEffect(() => {
    if (open) {
      if (contact) {
        form.reset({
          name: contact.name,
          relationship: contact.relationship,
          phone: contact.phone,
        });
      } else {
        form.reset({ name: "", relationship: "", phone: "+256 " });
      }
      setServerError(null);
    }
  }, [open, contact, form]);

  const onSubmit = async (values: EmergencyContactFormValues) => {
    setServerError(null);
    try {
      if (isEdit && contact) {
        await patientsApi.updateEmergencyContact(patientId, contact.id, values);
        toast({
          variant: "success",
          title: "Emergency contact updated",
          description: `${values.name} (${values.relationship}) saved.`,
        });
      } else {
        await patientsApi.addEmergencyContact(patientId, values);
        toast({
          variant: "success",
          title: "Emergency contact added",
          description: `${values.name} (${values.relationship}) added to patient record.`,
        });
      }
      onSaved();
      onOpenChange(false);
    } catch (err) {
      setServerError(getPlainErrorMessage(err));
    }
  };

  return (
    <Modal open={open} onOpenChange={onOpenChange}>
      <ModalContent
        title={isEdit ? "Edit emergency contact" : "Add emergency contact"}
        description="Person to reach in case of a clinical emergency."
      >
        {serverError ? (
          <div
            role="alert"
            className="mb-lg rounded border border-alert-danger-border bg-alert-danger-bg px-md py-sm font-body text-body-md text-alert-danger-text"
          >
            {serverError}
          </div>
        ) : null}

        <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-md" noValidate>
          <FormField
            label="Contact name"
            htmlFor="ec-name"
            required
            error={form.formState.errors.name?.message}
          >
            <Input
              id="ec-name"
              placeholder="e.g. Ssekitoleko Joseph"
              error={Boolean(form.formState.errors.name)}
              {...form.register("name")}
            />
          </FormField>

          <FormField
            label="Relationship"
            htmlFor="ec-rel"
            required
            error={form.formState.errors.relationship?.message}
          >
            <Input
              id="ec-rel"
              placeholder="e.g. Spouse, Parent, Sibling"
              error={Boolean(form.formState.errors.relationship)}
              {...form.register("relationship")}
            />
          </FormField>

          <FormField
            label="Phone number"
            htmlFor="ec-phone"
            required
            error={form.formState.errors.phone?.message}
          >
            <Input
              id="ec-phone"
              placeholder="+256 772 884 310"
              error={Boolean(form.formState.errors.phone)}
              {...form.register("phone")}
            />
          </FormField>

          <ModalFooter>
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={form.formState.isSubmitting}>
              {form.formState.isSubmitting ? "Saving..." : "Save contact"}
            </Button>
          </ModalFooter>
        </form>
      </ModalContent>
    </Modal>
  );
}
