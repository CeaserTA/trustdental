import * as React from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, ArrowLeft, Eye, EyeOff, LogIn, UserCheck } from "lucide-react";
import { hasAnyMockedModule } from "@/api";
import { useAuth } from "@/context/auth-context";
import { getPlainErrorMessage } from "@/lib/api-errors";
import { loginSchema, type LoginFormValues } from "@/lib/auth-schemas";
import { DEMO_PASSWORD } from "@/mocks/db";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";

const publicWebsiteUrl = import.meta.env.VITE_PUBLIC_SITE_URL?.trim()
  || (import.meta.env.DEV ? "http://localhost:3000" : "https://trustdental.dsmpride.com");

const DEMO_ACCOUNTS = [
  { role: "Admin", name: "Kigozi David", email: "admin@trustdental.ug" },
  { role: "Dentist", name: "Dr. Nabukenya Ruth", email: "ruth.nabukenya@trustdental.ug" },
  { role: "Receptionist", name: "Nakato Brenda", email: "brenda.nakato@trustdental.ug" },
  { role: "Accountant", name: "Mugisha Ronald", email: "ronald.mugisha@trustdental.ug" },
] as const;

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [serverError, setServerError] = React.useState<string | null>(null);
  const [showPassword, setShowPassword] = React.useState(false);

  const fromPath = (location.state as { from?: string } | null)?.from || "/";
  const timedOut = new URLSearchParams(location.search).get("reason") === "timeout";

  const form = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: "",
      password: "",
    },
  });

  const onSubmit = async (values: LoginFormValues) => {
    setServerError(null);
    try {
      await login(values.email, values.password);
      navigate(fromPath, { replace: true });
    } catch (err) {
      setServerError(getPlainErrorMessage(err, "Unable to sign in right now. Please try again."));
    }
  };

  const quickFill = (email: string) => {
    form.setValue("email", email, { shouldValidate: true });
    form.setValue("password", DEMO_PASSWORD, { shouldValidate: true });
    setServerError(null);
  };

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-background px-lg py-2xl">
      <div className="w-full max-w-md rounded border border-border bg-surface p-2xl">
        <a
          href={publicWebsiteUrl}
          className="mb-lg inline-flex items-center gap-sm rounded-sm font-label text-label-lg text-primary hover:text-primary-hover hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
        >
          <ArrowLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          Back to website
        </a>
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
            <h1 className="font-title text-page-title text-text-primary">Sign in</h1>
            <p className="mt-xs font-body text-body-md text-text-secondary">
              Enter your staff credentials to access clinic records.
            </p>
          </div>
        </header>

        {timedOut && !serverError ? (
          <div
            role="status"
            className="mb-lg flex items-start gap-sm rounded border border-status-pending-border bg-status-pending-bg px-md py-sm font-body text-body-md text-status-pending-text"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>You were signed out after a period of inactivity. Sign in again to continue.</span>
          </div>
        ) : null}

        {serverError ? (
          <div
            role="alert"
            className="mb-lg flex items-start gap-sm rounded border border-alert-danger-border bg-alert-danger-bg px-md py-sm font-body text-body-md text-alert-danger-text"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>{serverError}</span>
          </div>
        ) : null}

        <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-lg" noValidate>
          <FormField
            label="Email address"
            htmlFor="login-email"
            required
            error={form.formState.errors.email?.message}
          >
            <Input
              id="login-email"
              type="email"
              autoComplete="email"
              placeholder="name@trustdental.ug"
              error={Boolean(form.formState.errors.email)}
              {...form.register("email")}
            />
          </FormField>

          <FormField
            label="Password"
            htmlFor="login-password"
            required
            error={form.formState.errors.password?.message}
            action={
              <Link
                to="/forgot-password"
                className="font-label text-label-sm text-primary hover:text-primary-hover hover:underline"
              >
                Forgot password?
              </Link>
            }
          >
            <div className="relative">
              <Input
                id="login-password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                placeholder="Enter your password"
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

          <Button type="submit" disabled={form.formState.isSubmitting} className="mt-xs w-full">
            <LogIn className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>{form.formState.isSubmitting ? "Signing in..." : "Sign in"}</span>
          </Button>
        </form>

        {hasAnyMockedModule() ? (
          <section className="mt-xl border-t border-border pt-lg">
            <p className="mb-sm font-label text-label-sm text-text-secondary">
              Demo accounts (mock mode · password: <span className="tabular-nums">{DEMO_PASSWORD}</span>)
            </p>
            <div className="grid grid-cols-2 gap-sm">
              {DEMO_ACCOUNTS.map((acct) => (
                <button
                  key={acct.email}
                  type="button"
                  onClick={() => quickFill(acct.email)}
                  className="flex items-center gap-xs rounded border border-border bg-background px-md py-sm text-left transition-colors duration-state-change hover:bg-surface-subtle"
                >
                  <UserCheck
                    className="h-4 w-4 shrink-0 text-text-secondary"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <div className="flex min-w-0 flex-col">
                    <span className="truncate font-label text-label-sm text-text-primary">
                      {acct.role}
                    </span>
                    <span className="truncate font-caption text-caption text-text-secondary">
                      {acct.name}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </section>
        ) : null}

        <footer className="mt-xl flex items-center justify-between border-t border-border pt-lg text-text-secondary">
          <span className="font-caption text-caption">Trust Dental Clinic — Kololo, Kampala</span>
          <span className="font-caption text-caption">v1.0</span>
        </footer>
      </div>
    </main>
  );
}
