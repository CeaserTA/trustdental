import * as React from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { authApi } from "@/api";
import { getFieldErrors, getPlainErrorMessage } from "@/lib/api-errors";
import { changePasswordSchema, type ChangePasswordFormValues } from "@/lib/auth-schemas";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Modal, ModalContent, ModalFooter } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";

export interface ChangePasswordModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function ChangePasswordModal({ open, onOpenChange }: ChangePasswordModalProps) {
  const { toast } = useToast();
  const [serverError, setServerError] = React.useState<string | null>(null);

  const form = useForm<ChangePasswordFormValues>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: {
      current_password: "",
      password: "",
      password_confirmation: "",
    },
  });

  React.useEffect(() => {
    if (!open) {
      form.reset();
      setServerError(null);
    }
  }, [open, form]);

  const onSubmit = async (values: ChangePasswordFormValues) => {
    setServerError(null);
    try {
      const res = await authApi.changePassword(values);
      toast({
        variant: "success",
        title: "Password changed",
        description: res.message,
      });
      onOpenChange(false);
    } catch (err) {
      const fields = getFieldErrors(err);
      Object.entries(fields).forEach(([field, message]) => {
        if (field in values) {
          form.setError(field as keyof ChangePasswordFormValues, { message });
        }
      });
      setServerError(getPlainErrorMessage(err));
    }
  };

  return (
    <Modal open={open} onOpenChange={onOpenChange}>
      <ModalContent
        title="Change password"
        description="Update your Trust Dental sign-in password."
      >
        {serverError ? (
          <div
            role="alert"
            className="mb-lg rounded border border-alert-danger-border bg-alert-danger-bg px-md py-sm font-body text-body-md text-alert-danger-text"
          >
            {serverError}
          </div>
        ) : null}

        <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-lg" noValidate>
          <FormField
            label="Current password"
            htmlFor="cp-current"
            required
            error={form.formState.errors.current_password?.message}
          >
            <Input
              id="cp-current"
              type="password"
              autoComplete="current-password"
              error={Boolean(form.formState.errors.current_password)}
              {...form.register("current_password")}
            />
          </FormField>

          <FormField
            label="New password"
            htmlFor="cp-new"
            required
            hint="At least 8 characters"
            error={form.formState.errors.password?.message}
          >
            <Input
              id="cp-new"
              type="password"
              autoComplete="new-password"
              error={Boolean(form.formState.errors.password)}
              {...form.register("password")}
            />
          </FormField>

          <FormField
            label="Confirm new password"
            htmlFor="cp-confirm"
            required
            error={form.formState.errors.password_confirmation?.message}
          >
            <Input
              id="cp-confirm"
              type="password"
              autoComplete="new-password"
              error={Boolean(form.formState.errors.password_confirmation)}
              {...form.register("password_confirmation")}
            />
          </FormField>

          <ModalFooter>
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={form.formState.isSubmitting}>
              {form.formState.isSubmitting ? "Saving..." : "Save password"}
            </Button>
          </ModalFooter>
        </form>
      </ModalContent>
    </Modal>
  );
}
