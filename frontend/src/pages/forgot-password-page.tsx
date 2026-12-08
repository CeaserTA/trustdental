import * as React from "react";
import { Link } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeft, CheckCircle2, Mail } from "lucide-react";
import { authApi } from "@/api";
import { getPlainErrorMessage } from "@/lib/api-errors";
import { forgotPasswordSchema, type ForgotPasswordFormValues } from "@/lib/auth-schemas";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";

export function ForgotPasswordPage() {
  const [serverError, setServerError] = React.useState<string | null>(null);
  const [submittedInfo, setSubmittedInfo] = React.useState<{
    message: string;
    email: string;
    mockToken?: string;
  } | null>(null);

  const form = useForm<ForgotPasswordFormValues>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: "" },
  });

  const onSubmit = async (values: ForgotPasswordFormValues) => {
    setServerError(null);
    try {
      const res = await authApi.forgotPassword(values.email);
      setSubmittedInfo({
        message: res.message,
        email: values.email,
        mockToken: res.mock_reset_token,
      });
    } catch (err) {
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
            <h1 className="font-title text-page-title text-text-primary">Reset your password</h1>
            <p className="mt-xs font-body text-body-md text-text-secondary">
              Enter your staff email address to receive a password reset link.
            </p>
          </div>
        </header>

        {submittedInfo ? (
          <div className="flex flex-col gap-lg">
            <div
              role="status"
              className="flex items-start gap-sm rounded border border-status-paid-border bg-status-paid-bg px-md py-md text-status-paid-text"
            >
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <p className="font-body text-body-md">{submittedInfo.message}</p>
            </div>

            {submittedInfo.mockToken ? (
              <div className="flex flex-col gap-sm rounded border border-border bg-background p-md">
                <p className="font-label text-label-sm text-text-primary">
                  Mock mode reset link
                </p>
                <p className="font-caption text-caption text-text-secondary">
                  No email is sent in mock mode. Use the link below to test setting a new password:
                </p>
                <Button variant="primary" asChild>
                  <Link
                    to={`/reset-password?email=${encodeURIComponent(submittedInfo.email)}&token=${encodeURIComponent(submittedInfo.mockToken)}`}
                  >
                    Continue to reset password
                  </Link>
                </Button>
              </div>
            ) : null}

            <Button variant="secondary" asChild>
              <Link to="/login">
                <ArrowLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>Back to sign in</span>
              </Link>
            </Button>
          </div>
        ) : (
          <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-lg" noValidate>
            {serverError ? (
              <div
                role="alert"
                className="rounded border border-alert-danger-border bg-alert-danger-bg px-md py-sm font-body text-body-md text-alert-danger-text"
              >
                {serverError}
              </div>
            ) : null}

            <FormField
              label="Email address"
              htmlFor="forgot-email"
              required
              error={form.formState.errors.email?.message}
            >
              <Input
                id="forgot-email"
                type="email"
                autoComplete="email"
                placeholder="name@trustdental.ug"
                error={Boolean(form.formState.errors.email)}
                {...form.register("email")}
              />
            </FormField>

            <Button type="submit" disabled={form.formState.isSubmitting} className="w-full">
              <Mail className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              <span>{form.formState.isSubmitting ? "Sending..." : "Send reset link"}</span>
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
        )}
      </div>
    </main>
  );
}
