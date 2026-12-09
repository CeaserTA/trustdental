import * as React from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeft, Eye, EyeOff, KeyRound } from "lucide-react";
import { authApi } from "@/api";
import { getFieldErrors, getPlainErrorMessage } from "@/lib/api-errors";
import { resetPasswordSchema, type ResetPasswordFormValues } from "@/lib/auth-schemas";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";

export function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { toast } = useToast();
  const [serverError, setServerError] = React.useState<string | null>(null);
  const [showPassword, setShowPassword] = React.useState(false);
  const [showConfirm, setShowConfirm] = React.useState(false);

  const isInvite = searchParams.get("invite") === "1";
  const hasPrefilledToken = Boolean(searchParams.get("token"));

  const form = useForm<ResetPasswordFormValues>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: {
      email: searchParams.get("email") ?? "",
      token: searchParams.get("token") ?? "",
      password: "",
      password_confirmation: "",
    },
  });

  const onSubmit = async (values: ResetPasswordFormValues) => {
    setServerError(null);
    try {
      const res = await authApi.resetPassword(values);
      toast({
        variant: "success",
        title: "Password updated",
        description: res.message,
      });
      navigate("/login", { replace: true });
    } catch (err) {
      const fields = getFieldErrors(err);
      Object.entries(fields).forEach(([field, message]) => {
        if (field in values) {
          form.setError(field as keyof ResetPasswordFormValues, { message });
        }
      });
      setServerError(getPlainErrorMessage(err));
    }
  };

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-background px-lg py-2xl">
      <div className="w-full max-w-md rounded border border-border bg-surface p-2xl">
        <header className="mb-xl flex flex-col gap-sm">
          <div className="flex items-center gap-md">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded bg-primary text-on-primary">
              <span className="font-title text-body-semibold tracking-tight">TD</span>
            </div>
            <div className="flex flex-col">
              <span className="font-title text-card-title text-text-primary">Trust Dental</span>
              <span className="font-caption text-caption text-text-secondary">
                Kampala Clinic Records System
              </span>
            </div>
          </div>
          <div className="border-t border-border pt-md">
            <h1 className="font-title text-page-title text-text-primary">
              {isInvite ? "Create your password" : "Set new password"}
            </h1>
            <p className="mt-xs font-body text-body-md text-text-secondary">
              {isInvite
                ? "Set a personal password for your staff account. This one-time link will expire as soon as you save."
                : "Choose a new password with at least 8 characters."}
            </p>
          </div>
        </header>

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
            label="Email address"
            htmlFor="reset-email"
            required
            error={form.formState.errors.email?.message}
          >
            <Input
              id="reset-email"
              type="email"
              readOnly={isInvite && Boolean(searchParams.get("email"))}
              error={Boolean(form.formState.errors.email)}
              {...form.register("email")}
            />
          </FormField>

          {!hasPrefilledToken ? (
            <FormField
              label="Reset code"
              htmlFor="reset-token"
              required
              error={form.formState.errors.token?.message}
            >
              <Input
                id="reset-token"
                placeholder="Paste reset code"
                error={Boolean(form.formState.errors.token)}
                {...form.register("token")}
              />
            </FormField>
          ) : null}

          <FormField
            label="New password"
            htmlFor="reset-password"
            required
            hint="Minimum 8 characters"
            error={form.formState.errors.password?.message}
          >
            <div className="relative">
              <Input
                id="reset-password"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                className="pr-10"
                error={Boolean(form.formState.errors.password)}
                {...form.register("password")}
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-text-secondary hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                )}
              </button>
            </div>
          </FormField>

          <FormField
            label="Confirm new password"
            htmlFor="reset-password-confirm"
            required
            error={form.formState.errors.password_confirmation?.message}
          >
            <div className="relative">
              <Input
                id="reset-password-confirm"
                type={showConfirm ? "text" : "password"}
                autoComplete="new-password"
                className="pr-10"
                error={Boolean(form.formState.errors.password_confirmation)}
                {...form.register("password_confirmation")}
              />
              <button
                type="button"
                onClick={() => setShowConfirm((prev) => !prev)}
                aria-label={showConfirm ? "Hide password" : "Show password"}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-text-secondary hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                {showConfirm ? (
                  <EyeOff className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                )}
              </button>
            </div>
          </FormField>

          <Button type="submit" disabled={form.formState.isSubmitting} className="w-full">
            <KeyRound className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            <span>{form.formState.isSubmitting ? "Saving..." : "Save new password"}</span>
          </Button>

          <div className="text-center">
            <Link
              to="/login"
              className="inline-flex items-center gap-xs font-label text-label-sm text-text-secondary hover:text-text-primary hover:underline"
            >
              <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>Back to sign in</span>
            </Link>
          </div>
        </form>
      </div>
    </main>
  );
}
