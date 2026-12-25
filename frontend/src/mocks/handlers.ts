import { http, HttpResponse } from "msw";
import type {
  AppointmentStatus,
  FileCategory,
  PaymentMethod,
  Patient,
  TreatmentPlan,
  TreatmentPlanItem,
  TreatmentPlanStatus,
  VisitSummary,
} from "@/api/types";
import { findDentistConflict, findNextFreeSlot } from "@/lib/appointment-utils";
import {
  calculateInvoiceTotals,
  calculateLineTotal,
  requiresDiscountApproval,
} from "@/lib/billing-math";
import { computeFinancialReports } from "@/lib/report-utils";
import { formatPhoneUG, formatTime, getClinicTodayIso } from "@/lib/formatters";
import { normalizePhoneDigits } from "@/lib/patient-schemas";
import { can, type Role } from "@/lib/permissions";
import { loadMockDb, resetMockDb, saveMockDb, stripPassword } from "@/mocks/db";

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 5 * 60 * 1000; // 5 minutes
const VALID_ROLES: Role[] = ["admin", "dentist", "receptionist", "accountant"];

function getAuthedUser() {
  const db = loadMockDb();
  if (!db.currentUserId) return null;
  return db.users.find((u) => u.id === db.currentUserId && u.is_active) ?? null;
}

function unauthenticated() {
  return HttpResponse.json(
    { message: "Your session has expired. Please sign in again." },
    { status: 401 }
  );
}

function forbidden(message = "You do not have permission to perform this action.") {
  return HttpResponse.json({ message }, { status: 403 });
}

function patientForRole(patient: Patient, role: Role) {
  if (can(role, "billing.view")) return patient;
  const { outstanding_balance: _balance, ...clinicalPatient } = patient;
  return clinicalPatient;
}

function planItemForRole(item: TreatmentPlanItem, role: Role) {
  if (can(role, "billing.view")) return item;
  const { unit_price: _price, billed_invoice_id: _invoice, ...clinicalItem } = item;
  return clinicalItem;
}

function planForRole(plan: TreatmentPlan, role: Role) {
  return { ...plan, items: plan.items.map((item) => planItemForRole(item, role)) };
}

export const handlers = [
  /* ------------------------------------------------------------------------ */
  /* Authentication                                                           */
  /* ------------------------------------------------------------------------ */
  http.post("/api/v1/auth/login", async ({ request }) => {
    const body = (await request.json()) as { email?: string; password?: string };
    const email = (body.email ?? "").trim().toLowerCase();
    const password = body.password ?? "";

    if (!email || !password) {
      return HttpResponse.json(
        {
          message: "Please enter both your email address and password.",
          errors: {
            ...(email ? {} : { email: ["Email address is required."] }),
            ...(password ? {} : { password: ["Password is required."] }),
          },
        },
        { status: 422 }
      );
    }

    const db = loadMockDb();
    db.loginThrottle = db.loginThrottle ?? {};
    const throttle = db.loginThrottle[email] ?? { attempts: 0, lockedUntil: null };

    if (throttle.lockedUntil && new Date(throttle.lockedUntil).getTime() > Date.now()) {
      const remainingMins = Math.max(
        1,
        Math.ceil((new Date(throttle.lockedUntil).getTime() - Date.now()) / 60_000)
      );
      return HttpResponse.json(
        {
          message: `Account temporarily locked after repeated failed sign-in attempts. Try again in ${remainingMins} minute${remainingMins === 1 ? "" : "s"}.`,
        },
        { status: 429 }
      );
    }

    const user = db.users.find((u) => u.email.toLowerCase() === email);

    if (user && !user.is_active) {
      return HttpResponse.json(
        { message: "This account has been deactivated. Contact the clinic administrator." },
        { status: 403 }
      );
    }

    if (!user || user.password !== password) {
      const nextAttempts = throttle.attempts + 1;
      if (nextAttempts >= MAX_FAILED_ATTEMPTS) {
        db.loginThrottle[email] = {
          attempts: nextAttempts,
          lockedUntil: new Date(Date.now() + LOCKOUT_MS).toISOString(),
        };
        saveMockDb(db);
        return HttpResponse.json(
          {
            message:
              "Too many failed sign-in attempts. This email is temporarily locked for 5 minutes.",
          },
          { status: 429 }
        );
      }

      db.loginThrottle[email] = { attempts: nextAttempts, lockedUntil: null };
      saveMockDb(db);
      const left = MAX_FAILED_ATTEMPTS - nextAttempts;
      return HttpResponse.json(
        {
          message: `The email address or password you entered is incorrect. ${left} attempt${left === 1 ? "" : "s"} remaining before temporary lockout.`,
          errors: { email: ["Invalid email or password."] },
        },
        { status: 422 }
      );
    }

    // Successful sign-in clears throttle
    delete db.loginThrottle[email];
    user.last_login_at = new Date().toISOString();
    db.currentUserId = user.id;
    saveMockDb(db);

    return HttpResponse.json({ data: stripPassword(user) });
  }),

  http.post("/api/v1/auth/logout", () => {
    const db = loadMockDb();
    db.currentUserId = null;
    saveMockDb(db);
    return new HttpResponse(null, { status: 204 });
  }),

  http.get("/api/v1/auth/me", () => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    return HttpResponse.json({ data: stripPassword(user) });
  }),

  http.put("/api/v1/auth/password", async ({ request }) => {
    const authed = getAuthedUser();
    if (!authed) return unauthenticated();

    const body = (await request.json()) as {
      current_password?: string;
      password?: string;
      password_confirmation?: string;
    };

    const errors: Record<string, string[]> = {};
    if (!body.current_password) {
      errors.current_password = ["Enter your current password."];
    } else if (body.current_password !== authed.password) {
      errors.current_password = ["Your current password is incorrect."];
    }

    if (!body.password || body.password.length < 8) {
      errors.password = ["New password must be at least 8 characters."];
    }

    if (body.password !== body.password_confirmation) {
      errors.password_confirmation = ["Password confirmation does not match."];
    }

    if (Object.keys(errors).length > 0) {
      return HttpResponse.json(
        { message: "Please fix the password fields below.", errors },
        { status: 422 }
      );
    }

    const db = loadMockDb();
    const record = db.users.find((u) => u.id === authed.id);
    if (record && body.password) {
      record.password = body.password;
      saveMockDb(db);
    }

    return HttpResponse.json({ message: "Your password has been updated." });
  }),

  http.post("/api/v1/auth/forgot-password", async ({ request }) => {
    const body = (await request.json()) as { email?: string };
    const email = (body.email ?? "").trim().toLowerCase();

    if (!email || !email.includes("@")) {
      return HttpResponse.json(
        {
          message: "Enter a valid staff email address.",
          errors: { email: ["Enter a valid staff email address."] },
        },
        { status: 422 }
      );
    }

    const db = loadMockDb();
    db.passwordResets = db.passwordResets ?? [];
    const user = db.users.find((u) => u.email.toLowerCase() === email && u.is_active);

    let mockResetToken: string | undefined;
    if (user) {
      mockResetToken = `td-reset-${Math.random().toString(36).slice(2, 10)}`;
      db.passwordResets = db.passwordResets.filter((r) => r.email !== email);
      db.passwordResets.push({
        email,
        token: mockResetToken,
        expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
      });
      saveMockDb(db);
    }

    return HttpResponse.json({
      message:
        "If an active staff account matches that email, a password reset link has been prepared.",
      ...(mockResetToken ? { mock_reset_token: mockResetToken } : {}),
    });
  }),

  http.post("/api/v1/auth/reset-password", async ({ request }) => {
    const body = (await request.json()) as {
      token?: string;
      email?: string;
      password?: string;
      password_confirmation?: string;
    };
    const email = (body.email ?? "").trim().toLowerCase();
    const token = (body.token ?? "").trim();

    const errors: Record<string, string[]> = {};
    if (!token) errors.token = ["Reset token is required."];
    if (!email) errors.email = ["Email address is required."];
    if (!body.password || body.password.length < 8) {
      errors.password = ["New password must be at least 8 characters."];
    }
    if (body.password !== body.password_confirmation) {
      errors.password_confirmation = ["Password confirmation does not match."];
    }

    if (Object.keys(errors).length > 0) {
      return HttpResponse.json(
        { message: "Please check the fields below.", errors },
        { status: 422 }
      );
    }

    const db = loadMockDb();
    db.passwordResets = db.passwordResets ?? [];
    const match = db.passwordResets.find(
      (r) =>
        r.email === email &&
        r.token === token &&
        new Date(r.expiresAt).getTime() > Date.now()
    );

    if (!match) {
      return HttpResponse.json(
        {
          message: "This password reset link is invalid or has expired. Request a new one.",
          errors: { token: ["Invalid or expired reset token."] },
        },
        { status: 422 }
      );
    }

    const user = db.users.find((u) => u.email.toLowerCase() === email);
    if (!user || !user.is_active) {
      return HttpResponse.json(
        { message: "This account is not active. Contact the clinic administrator." },
        { status: 403 }
      );
    }

    user.password = body.password!;
    db.passwordResets = db.passwordResets.filter((r) => r.email !== email);
    if (db.loginThrottle) delete db.loginThrottle[email];
    saveMockDb(db);

    return HttpResponse.json({ message: "Password reset successfully. You can now sign in." });
  }),

  /* ------------------------------------------------------------------------ */
  /* Users Management (Admin only)                                            */
  /* ------------------------------------------------------------------------ */
  http.get("/api/v1/users", ({ request }) => {
    const authed = getAuthedUser();
    if (!authed) return unauthenticated();
    if (!can(authed.role, "users.manage")) return forbidden();

    const url = new URL(request.url);
    const search = (url.searchParams.get("search") ?? "").trim().toLowerCase();
    const roleFilter = url.searchParams.get("role") ?? "all";
    const statusFilter = url.searchParams.get("is_active") ?? "all";
    const sort = url.searchParams.get("sort") ?? "name";
    const page = Math.max(1, Number(url.searchParams.get("page") ?? 1));
    const perPage = Math.min(100, Math.max(1, Number(url.searchParams.get("per_page") ?? 20)));

    const db = loadMockDb();
    let list = db.users.map(stripPassword);

    if (search) {
      list = list.filter(
        (u) =>
          u.name.toLowerCase().includes(search) ||
          u.email.toLowerCase().includes(search) ||
          u.phone.toLowerCase().includes(search)
      );
    }

    if (roleFilter !== "all") {
      list = list.filter((u) => u.role === roleFilter);
    }

    if (statusFilter === "active") {
      list = list.filter((u) => u.is_active);
    } else if (statusFilter === "inactive") {
      list = list.filter((u) => !u.is_active);
    }

    const desc = sort.startsWith("-");
    const field = desc ? sort.slice(1) : sort;
    list.sort((a, b) => {
      const dir = desc ? -1 : 1;
      if (field === "role") return a.role.localeCompare(b.role) * dir;
      if (field === "last_login_at") {
        return (a.last_login_at ?? "").localeCompare(b.last_login_at ?? "") * dir;
      }
      return a.name.localeCompare(b.name) * dir;
    });

    const total = list.length;
    const start = (page - 1) * perPage;

    return HttpResponse.json({
      data: list.slice(start, start + perPage),
      meta: {
        current_page: page,
        per_page: perPage,
        total,
        last_page: Math.max(1, Math.ceil(total / perPage)),
      },
    });
  }),

  http.post("/api/v1/users", async ({ request }) => {
    const authed = getAuthedUser();
    if (!authed) return unauthenticated();
    if (!can(authed.role, "users.manage")) return forbidden();

    const body = (await request.json()) as {
      name?: string;
      email?: string;
      phone?: string;
      role?: Role;
      password?: string;
    };

    const db = loadMockDb();
    const errors: Record<string, string[]> = {};
    const name = (body.name ?? "").trim();
    const email = (body.email ?? "").trim().toLowerCase();
    const phone = (body.phone ?? "").trim();

    if (name.length < 2) errors.name = ["Enter the staff member's full name."];
    if (!email || !email.includes("@")) {
      errors.email = ["Enter a valid email address."];
    } else if (db.users.some((u) => u.email.toLowerCase() === email)) {
      errors.email = ["A staff account with this email already exists."];
    }
    if (phone.length < 9) errors.phone = ["Enter a valid Ugandan phone number (+256...)."];
    if (!body.role || !VALID_ROLES.includes(body.role)) {
      errors.role = ["Select a valid staff role."];
    }
    if (!body.password || body.password.length < 8) {
      errors.password = ["Temporary password must be at least 8 characters."];
    }

    if (Object.keys(errors).length > 0) {
      return HttpResponse.json(
        { message: "Please fix the highlighted fields.", errors },
        { status: 422 }
      );
    }

    const nextId = Math.max(0, ...db.users.map((u) => u.id)) + 1;
    const created = {
      id: nextId,
      name,
      email,
      phone,
      role: body.role!,
      is_active: true,
      last_login_at: null,
      password: body.password!,
    };
    db.users.push(created);
    saveMockDb(db);

    return HttpResponse.json({ data: stripPassword(created) }, { status: 201 });
  }),

  http.put("/api/v1/users/:id", async ({ params, request }) => {
    const authed = getAuthedUser();
    if (!authed) return unauthenticated();
    if (!can(authed.role, "users.manage")) return forbidden();

    const db = loadMockDb();
    const id = Number(params.id);
    const user = db.users.find((u) => u.id === id);
    if (!user) {
      return HttpResponse.json({ message: "Staff user not found." }, { status: 404 });
    }

    const body = (await request.json()) as {
      name?: string;
      email?: string;
      phone?: string;
      role?: Role;
    };

    const errors: Record<string, string[]> = {};
    const name = (body.name ?? "").trim();
    const email = (body.email ?? "").trim().toLowerCase();
    const phone = (body.phone ?? "").trim();

    if (name.length < 2) errors.name = ["Enter the staff member's full name."];
    if (!email || !email.includes("@")) {
      errors.email = ["Enter a valid email address."];
    } else if (db.users.some((u) => u.id !== id && u.email.toLowerCase() === email)) {
      errors.email = ["Another staff account already uses this email."];
    }
    if (phone.length < 9) errors.phone = ["Enter a valid Ugandan phone number (+256...)."];
    if (!body.role || !VALID_ROLES.includes(body.role)) {
      errors.role = ["Select a valid staff role."];
    }

    if (Object.keys(errors).length > 0) {
      return HttpResponse.json(
        { message: "Please fix the highlighted fields.", errors },
        { status: 422 }
      );
    }

    user.name = name;
    user.email = email;
    user.phone = phone;
    user.role = body.role!;
    saveMockDb(db);

    return HttpResponse.json({ data: stripPassword(user) });
  }),

  http.post("/api/v1/users/:id/deactivate", ({ params }) => {
    const authed = getAuthedUser();
    if (!authed) return unauthenticated();
    if (!can(authed.role, "users.manage")) return forbidden();

    const id = Number(params.id);
    if (id === authed.id) {
      return HttpResponse.json(
        { message: "You cannot deactivate your own account." },
        { status: 422 }
      );
    }

    const db = loadMockDb();
    const user = db.users.find((u) => u.id === id);
    if (!user) {
      return HttpResponse.json({ message: "Staff user not found." }, { status: 404 });
    }

    user.is_active = false;
    saveMockDb(db);
    return HttpResponse.json({ data: stripPassword(user) });
  }),

  http.post("/api/v1/users/:id/activate", ({ params }) => {
    const authed = getAuthedUser();
    if (!authed) return unauthenticated();
    if (!can(authed.role, "users.manage")) return forbidden();

    const db = loadMockDb();
    const user = db.users.find((u) => u.id === Number(params.id));
    if (!user) {
      return HttpResponse.json({ message: "Staff user not found." }, { status: 404 });
    }

    user.is_active = true;
    saveMockDb(db);
    return HttpResponse.json({ data: stripPassword(user) });
  }),

  http.post("/api/v1/users/:id/reset-password", async ({ params, request }) => {
    const authed = getAuthedUser();
    if (!authed) return unauthenticated();
    if (!can(authed.role, "users.manage")) return forbidden();

    const body = (await request.json()) as { password?: string };
    if (!body.password || body.password.length < 8) {
      return HttpResponse.json(
        {
          message: "Temporary password must be at least 8 characters.",
          errors: { password: ["Temporary password must be at least 8 characters."] },
        },
        { status: 422 }
      );
    }

    const db = loadMockDb();
    const user = db.users.find((u) => u.id === Number(params.id));
    if (!user) {
      return HttpResponse.json({ message: "Staff user not found." }, { status: 404 });
    }

    user.password = body.password;
    if (db.loginThrottle) delete db.loginThrottle[user.email.toLowerCase()];
    saveMockDb(db);

    return HttpResponse.json({ message: `Temporary password set for ${user.name}.` });
  }),

  /* ------------------------------------------------------------------------ */
  /* Patients                                                                 */
  /* ------------------------------------------------------------------------ */
  http.get("/api/v1/patients", ({ request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "patients.view")) return forbidden();

    const url = new URL(request.url);
    const search = (url.searchParams.get("search") ?? "").trim().toLowerCase();
    const canViewBilling = can(user.role, "billing.view");
    const balance = canViewBilling ? url.searchParams.get("balance") : null;
    const lastVisit = url.searchParams.get("last_visit") ?? "any";
    const sort = url.searchParams.get("sort") ?? "name";
    const page = Math.max(1, Number(url.searchParams.get("page") ?? 1));
    const perPage = Math.min(100, Math.max(1, Number(url.searchParams.get("per_page") ?? 20)));

    const db = loadMockDb();
    let list = [...db.patients];

    if (search) {
      list = list.filter(
        (p) =>
          p.full_name.toLowerCase().includes(search) ||
          p.patient_number.toLowerCase().includes(search) ||
          p.phone.toLowerCase().includes(search) ||
          normalizePhoneDigits(p.phone).includes(normalizePhoneDigits(search))
      );
    }

    if (balance === "outstanding") {
      list = list.filter((p) => (p.outstanding_balance ?? 0) > 0);
    } else if (balance === "clear") {
      list = list.filter((p) => (p.outstanding_balance ?? 0) === 0);
    }

    if (lastVisit === "30d" || lastVisit === "6m") {
      const refNow = new Date("2026-12-08T23:59:59+03:00").getTime();
      const windowDays = lastVisit === "30d" ? 30 : 180;
      const cutoff = refNow - windowDays * 24 * 60 * 60 * 1000;
      list = list.filter((p) => p.last_visit_at && new Date(p.last_visit_at).getTime() >= cutoff);
    }

    const desc = sort.startsWith("-");
    const field = desc ? sort.slice(1) : sort;
    list.sort((a, b) => {
      const dir = desc ? -1 : 1;
      if (field === "patient_number") return a.patient_number.localeCompare(b.patient_number) * dir;
      if (canViewBilling && field === "outstanding_balance") {
        return ((a.outstanding_balance ?? 0) - (b.outstanding_balance ?? 0)) * dir;
      }
      if (field === "last_visit_at") {
        return (a.last_visit_at ?? "").localeCompare(b.last_visit_at ?? "") * dir;
      }
      return a.full_name.localeCompare(b.full_name) * dir;
    });

    const sanitized = list.map((p) => {
      if (user.role === "accountant") {
        const {
          allergies: _allergies,
          chronic_conditions: _cc,
          notes: _notes,
          ...limited
        } = p;
        return limited;
      }
      return patientForRole(p, user.role);
    });

    const total = sanitized.length;
    const start = (page - 1) * perPage;
    const data = sanitized.slice(start, start + perPage);

    return HttpResponse.json({
      data,
      meta: {
        current_page: page,
        per_page: perPage,
        total,
        last_page: Math.max(1, Math.ceil(total / perPage)),
      },
    });
  }),

  http.post("/api/v1/patients/check-duplicate", async ({ request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "patients.create")) return forbidden();

    const body = (await request.json()) as {
      first_name?: string;
      last_name?: string;
      phone?: string;
    };
    const normPhone = normalizePhoneDigits(body.phone ?? "");
    const first = (body.first_name ?? "").trim().toLowerCase();
    const last = (body.last_name ?? "").trim().toLowerCase();

    const db = loadMockDb();
    const matches = db.patients
      .map((p) => {
        const samePhone = normPhone.length >= 9 && normalizePhoneDigits(p.phone) === normPhone;
        const similarName =
          last.length >= 2 &&
          p.last_name.toLowerCase() === last &&
          (first.length < 2 || p.first_name.toLowerCase().startsWith(first.slice(0, 2)));

        if (samePhone && similarName) {
          return {
            id: p.id,
            patient_number: p.patient_number,
            full_name: p.full_name,
            phone: p.phone,
            date_of_birth: p.date_of_birth,
            reason: "Matching phone number and similar name",
          };
        }
        if (samePhone) {
          return {
            id: p.id,
            patient_number: p.patient_number,
            full_name: p.full_name,
            phone: p.phone,
            date_of_birth: p.date_of_birth,
            reason: "Matching phone number",
          };
        }
        if (similarName && first.length >= 2 && p.first_name.toLowerCase() === first) {
          return {
            id: p.id,
            patient_number: p.patient_number,
            full_name: p.full_name,
            phone: p.phone,
            date_of_birth: p.date_of_birth,
            reason: "Same full name",
          };
        }
        return null;
      })
      .filter((m): m is NonNullable<typeof m> => m !== null);

    return HttpResponse.json({ matches });
  }),

  http.post("/api/v1/patients", async ({ request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "patients.create")) return forbidden();

    const body = (await request.json()) as Record<string, string | null | undefined>;
    const firstName = (body.first_name ?? "").trim();
    const lastName = (body.last_name ?? "").trim();
    const phone = (body.phone ?? "").trim();
    const dob = (body.date_of_birth ?? "").trim();
    const gender = (body.gender ?? "") as "male" | "female" | "other";

    const errors: Record<string, string[]> = {};
    if (firstName.length < 2) errors.first_name = ["Enter the patient's first name."];
    if (lastName.length < 2) errors.last_name = ["Enter the patient's surname."];
    if (!dob) errors.date_of_birth = ["Enter the patient's date of birth."];
    if (!["male", "female", "other"].includes(gender)) errors.gender = ["Select gender."];
    if (phone.length < 9) errors.phone = ["Enter a valid Ugandan phone number (+256...)."];

    if (Object.keys(errors).length > 0) {
      return HttpResponse.json(
        { message: "Please fix the highlighted fields.", errors },
        { status: 422 }
      );
    }

    const db = loadMockDb();
    const nextId = Math.max(100, ...db.patients.map((p) => p.id)) + 1;
    const maxNum = Math.max(
      151,
      ...db.patients.map((p) => Number(p.patient_number.replace(/\D/g, "")) || 0)
    );
    const patientNumber = `TD-${String(maxNum + 1).padStart(6, "0")}`;

    const created = {
      id: nextId,
      patient_number: patientNumber,
      first_name: firstName,
      last_name: lastName,
      full_name: `${lastName} ${firstName}`,
      date_of_birth: dob,
      gender,
      phone: formatPhoneUG(phone),
      alternative_phone: body.alternative_phone ? formatPhoneUG(body.alternative_phone) : null,
      email: body.email?.trim() || null,
      address: body.address?.trim() || null,
      occupation: body.occupation?.trim() || null,
      national_id: body.national_id?.trim() || null,
      notes: body.notes?.trim() || null,
      sms_opt_out: false,
      last_visit_at: null,
      outstanding_balance: 0,
      allergies: null,
      chronic_conditions: null,
      primary_dentist_name: null,
      registered_by: user.id,
      created_at: new Date().toISOString(),
    };

    db.patients.unshift(created);
    saveMockDb(db);
    return HttpResponse.json({ data: created }, { status: 201 });
  }),

  http.get("/api/v1/patients/:id", ({ params }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "patients.view")) return forbidden();

    const db = loadMockDb();
    const id = Number(params.id);
    const patient = db.patients.find((p) => p.id === id);
    if (!patient) {
      return HttpResponse.json({ message: "Patient not found." }, { status: 404 });
    }

    const upcomingAppointments = db.appointments
      .filter((a) => a.patient_id === id && a.status !== "cancelled" && a.status !== "completed")
      .sort((a, b) => a.starts_at.localeCompare(b.starts_at));

    const patientInvoices = db.invoices.filter((inv) => inv.patient_id === id);
    const latestInv = patientInvoices[0] ?? null;
    const latestInvoice = latestInv
      ? {
          id: latestInv.id,
          invoice_number: latestInv.invoice_number,
          due_date: latestInv.due_date,
          balance: latestInv.balance,
          status: latestInv.status,
        }
      : null;

    if (user.role === "accountant") {
      const {
        allergies: _allergies,
        chronic_conditions: _cc,
        notes: _notes,
        ...limited
      } = patient;
      return HttpResponse.json({
        data: {
          ...limited,
          upcoming_appointments: upcomingAppointments,
          latest_invoice: latestInvoice,
        },
      });
    }

    const emergencyContacts = (db.emergencyContacts ?? []).filter((c) => c.patient_id === id);
    const medicalHistory = (db.medicalHistories ?? []).find((m) => m.patient_id === id) ?? null;
    const dentalHistory = (db.dentalHistories ?? []).find((d) => d.patient_id === id) ?? null;
    const recentVisits = (db.visits ?? [])
      .filter((v) => v.patient_id === id)
      .sort((a, b) => b.visited_at.localeCompare(a.visited_at));

    return HttpResponse.json({
      data: {
        ...patientForRole(patient, user.role),
        emergency_contacts: emergencyContacts,
        medical_history: medicalHistory,
        dental_history: dentalHistory,
        recent_visits: recentVisits,
        upcoming_appointments: upcomingAppointments,
        ...(can(user.role, "billing.view") ? { latest_invoice: latestInvoice } : {}),
      },
    });
  }),

  http.put("/api/v1/patients/:id", async ({ params, request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "patients.edit")) return forbidden();

    const db = loadMockDb();
    const patient = db.patients.find((p) => p.id === Number(params.id));
    if (!patient) {
      return HttpResponse.json({ message: "Patient not found." }, { status: 404 });
    }

    const body = (await request.json()) as Record<string, string | null | undefined>;
    const firstName = (body.first_name ?? "").trim();
    const lastName = (body.last_name ?? "").trim();
    const phone = (body.phone ?? "").trim();
    const dob = (body.date_of_birth ?? "").trim();
    const gender = (body.gender ?? "") as "male" | "female" | "other";

    if (firstName.length < 2 || lastName.length < 2 || !dob || phone.length < 9) {
      return HttpResponse.json(
        { message: "Please complete all required patient details." },
        { status: 422 }
      );
    }

    patient.first_name = firstName;
    patient.last_name = lastName;
    patient.full_name = `${lastName} ${firstName}`;
    patient.date_of_birth = dob;
    patient.gender = gender;
    patient.phone = formatPhoneUG(phone);
    patient.alternative_phone = body.alternative_phone ? formatPhoneUG(body.alternative_phone) : null;
    patient.email = body.email?.trim() || null;
    patient.address = body.address?.trim() || null;
    patient.occupation = body.occupation?.trim() || null;
    patient.national_id = body.national_id?.trim() || null;
    patient.notes = body.notes?.trim() || null;

    saveMockDb(db);
    return HttpResponse.json({ data: patientForRole(patient, user.role) });
  }),

  http.post("/api/v1/patients/:id/emergency-contacts", async ({ params, request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "patients.edit")) return forbidden();

    const patientId = Number(params.id);
    const body = (await request.json()) as {
      name?: string;
      relationship?: string;
      phone?: string;
    };

    if (!body.name?.trim() || !body.relationship?.trim() || !body.phone?.trim()) {
      return HttpResponse.json(
        { message: "Name, relationship, and phone number are required." },
        { status: 422 }
      );
    }

    const db = loadMockDb();
    db.emergencyContacts = db.emergencyContacts ?? [];
    const nextId = Math.max(0, ...db.emergencyContacts.map((c) => c.id)) + 1;
    const created = {
      id: nextId,
      patient_id: patientId,
      name: body.name.trim(),
      relationship: body.relationship.trim(),
      phone: formatPhoneUG(body.phone.trim()),
    };
    db.emergencyContacts.push(created);
    saveMockDb(db);
    return HttpResponse.json({ data: created }, { status: 201 });
  }),

  http.put("/api/v1/patients/:id/emergency-contacts/:contactId", async ({ params, request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "patients.edit")) return forbidden();

    const db = loadMockDb();
    const contact = (db.emergencyContacts ?? []).find(
      (c) => c.id === Number(params.contactId) && c.patient_id === Number(params.id)
    );
    if (!contact) {
      return HttpResponse.json({ message: "Emergency contact not found." }, { status: 404 });
    }

    const body = (await request.json()) as {
      name?: string;
      relationship?: string;
      phone?: string;
    };
    contact.name = (body.name ?? contact.name).trim();
    contact.relationship = (body.relationship ?? contact.relationship).trim();
    contact.phone = formatPhoneUG((body.phone ?? contact.phone).trim());
    saveMockDb(db);
    return HttpResponse.json({ data: contact });
  }),

  http.delete("/api/v1/patients/:id/emergency-contacts/:contactId", ({ params }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "patients.edit")) return forbidden();

    const db = loadMockDb();
    db.emergencyContacts = (db.emergencyContacts ?? []).filter(
      (c) => !(c.id === Number(params.contactId) && c.patient_id === Number(params.id))
    );
    saveMockDb(db);
    return new HttpResponse(null, { status: 204 });
  }),

  http.put("/api/v1/patients/:id/medical-history", async ({ params, request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "clinical.history.edit")) {
      return forbidden("Only Admin or Dentist users can edit medical history.");
    }

    const patientId = Number(params.id);
    const db = loadMockDb();
    const patient = db.patients.find((p) => p.id === patientId);
    if (!patient) {
      return HttpResponse.json({ message: "Patient not found." }, { status: 404 });
    }

    const body = (await request.json()) as {
      allergies?: string | null;
      current_medications?: string | null;
      chronic_conditions?: string | null;
      previous_surgeries?: string | null;
      is_pregnant?: boolean;
      smoker?: boolean;
      other_notes?: string | null;
    };

    const record = {
      patient_id: patientId,
      allergies: body.allergies?.trim() || null,
      current_medications: body.current_medications?.trim() || null,
      chronic_conditions: body.chronic_conditions?.trim() || null,
      previous_surgeries: body.previous_surgeries?.trim() || null,
      is_pregnant: Boolean(body.is_pregnant),
      smoker: Boolean(body.smoker),
      other_notes: body.other_notes?.trim() || null,
      updated_at: new Date().toISOString(),
      updated_by_name: user.name,
    };

    db.medicalHistories = (db.medicalHistories ?? []).filter((m) => m.patient_id !== patientId);
    db.medicalHistories.push(record);
    patient.allergies = record.allergies;
    patient.chronic_conditions = record.chronic_conditions;
    saveMockDb(db);

    return HttpResponse.json({ data: record });
  }),

  http.put("/api/v1/patients/:id/dental-history", async ({ params, request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "clinical.history.edit")) {
      return forbidden("Only Admin or Dentist users can edit dental history.");
    }

    const patientId = Number(params.id);
    const db = loadMockDb();
    if (!db.patients.some((p) => p.id === patientId)) {
      return HttpResponse.json({ message: "Patient not found." }, { status: 404 });
    }

    const body = (await request.json()) as {
      last_dental_visit?: string | null;
      chief_complaint_at_registration?: string | null;
      previous_treatments?: string | null;
      habits?: string | null;
      notes?: string | null;
    };

    const record = {
      patient_id: patientId,
      last_dental_visit: body.last_dental_visit?.trim() || null,
      chief_complaint_at_registration: body.chief_complaint_at_registration?.trim() || null,
      previous_treatments: body.previous_treatments?.trim() || null,
      habits: body.habits?.trim() || null,
      notes: body.notes?.trim() || null,
      updated_at: new Date().toISOString(),
    };

    db.dentalHistories = (db.dentalHistories ?? []).filter((d) => d.patient_id !== patientId);
    db.dentalHistories.push(record);
    saveMockDb(db);

    return HttpResponse.json({ data: record });
  }),

  /* ------------------------------------------------------------------------ */
  /* Appointments & Dentists                                                  */
  /* ------------------------------------------------------------------------ */
  http.get("/api/v1/dentists", () => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    const db = loadMockDb();
    const dentists = db.users
      .filter((u) => u.role === "dentist" && u.is_active)
      .map((u) => ({ id: u.id, name: u.name }));
    return HttpResponse.json({ data: dentists });
  }),

  http.get("/api/v1/appointments", ({ request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "appointments.view")) return forbidden();

    const url = new URL(request.url);
    const status = url.searchParams.get("status");
    const date = url.searchParams.get("date");
    const from = url.searchParams.get("from");
    const to = url.searchParams.get("to");
    const dentistId = url.searchParams.get("dentist_id");
    const patientId = url.searchParams.get("patient_id");
    const search = (url.searchParams.get("search") ?? "").trim().toLowerCase();
    const page = Math.max(1, Number(url.searchParams.get("page") ?? 1));
    const perPage = Math.min(200, Math.max(1, Number(url.searchParams.get("per_page") ?? 50)));

    const db = loadMockDb();
    let list = [...db.appointments];

    if (status && status !== "all") {
      list = list.filter((a) => a.status === status);
    }
    if (date) {
      list = list.filter((a) => a.starts_at.slice(0, 10) === date);
    }
    if (from) {
      list = list.filter((a) => a.starts_at.slice(0, 10) >= from);
    }
    if (to) {
      list = list.filter((a) => a.starts_at.slice(0, 10) <= to);
    }
    if (dentistId && dentistId !== "all") {
      list = list.filter((a) => a.dentist_id === Number(dentistId));
    }
    if (patientId) {
      list = list.filter((a) => a.patient_id === Number(patientId));
    }
    if (search) {
      list = list.filter(
        (a) =>
          a.patient_name.toLowerCase().includes(search) ||
          a.patient_number.toLowerCase().includes(search) ||
          a.dentist_name.toLowerCase().includes(search) ||
          a.reason.toLowerCase().includes(search)
      );
    }

    list.sort((a, b) => a.starts_at.localeCompare(b.starts_at));

    const total = list.length;
    const start = (page - 1) * perPage;

    return HttpResponse.json({
      data: list.slice(start, start + perPage),
      meta: {
        current_page: page,
        per_page: perPage,
        total,
        last_page: Math.max(1, Math.ceil(total / perPage)),
      },
    });
  }),

  http.post("/api/v1/appointments", async ({ request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "appointments.create")) return forbidden();

    const body = (await request.json()) as {
      patient_id?: number;
      dentist_id?: number;
      starts_at?: string;
      ends_at?: string;
      reason?: string;
      notes?: string | null;
    };

    const db = loadMockDb();
    const patient = db.patients.find((p) => p.id === Number(body.patient_id));
    const dentist = db.users.find(
      (u) => u.id === Number(body.dentist_id) && u.role === "dentist" && u.is_active
    );

    const errors: Record<string, string[]> = {};
    if (!patient) errors.patient_id = ["Select a valid patient."];
    if (!dentist) errors.dentist_id = ["Select an active dentist."];
    if (!body.starts_at || !body.ends_at) errors.starts_at = ["Select a valid date and time."];
    if (!body.reason?.trim()) errors.reason = ["Enter the reason for the appointment."];

    if (Object.keys(errors).length > 0) {
      return HttpResponse.json(
        { message: "Please fix the highlighted fields.", errors },
        { status: 422 }
      );
    }

    const durationMins = Math.max(
      15,
      Math.round(
        (new Date(body.ends_at!).getTime() - new Date(body.starts_at!).getTime()) / 60_000
      )
    );
    const conflict = findDentistConflict(db.appointments, dentist!.id, body.starts_at!, body.ends_at!);
    if (conflict) {
      const nextSlot = findNextFreeSlot(db.appointments, dentist!.id, body.starts_at!, durationMins);
      return HttpResponse.json(
        {
          message: `${dentist!.name} already has an appointment with ${conflict.patient_name} from ${formatTime(conflict.starts_at)} to ${formatTime(conflict.ends_at)}.`,
          errors: { starts_at: ["Selected time overlaps with an existing booking."] },
          ...(nextSlot ? { next_free_slot: nextSlot } : {}),
        },
        { status: 409 }
      );
    }

    const nextId = Math.max(500, ...db.appointments.map((a) => a.id)) + 1;
    const created = {
      id: nextId,
      patient_id: patient!.id,
      patient_name: patient!.full_name,
      patient_number: patient!.patient_number,
      dentist_id: dentist!.id,
      dentist_name: dentist!.name,
      starts_at: body.starts_at!,
      ends_at: body.ends_at!,
      status: "scheduled" as AppointmentStatus,
      reason: body.reason!.trim(),
      notes: body.notes?.trim() || null,
      created_by: user.id,
    };

    db.appointments.push(created);
    saveMockDb(db);
    return HttpResponse.json({ data: created }, { status: 201 });
  }),

  http.put("/api/v1/appointments/:id", async ({ params, request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();

    const db = loadMockDb();
    const id = Number(params.id);
    const appt = db.appointments.find((a) => a.id === id);
    if (!appt) {
      return HttpResponse.json({ message: "Appointment not found." }, { status: 404 });
    }

    const canEdit =
      can(user.role, "appointments.edit_all") ||
      (can(user.role, "appointments.edit_own") && appt.dentist_id === user.id);
    if (!canEdit) {
      return forbidden("You do not have permission to edit this appointment.");
    }

    const body = (await request.json()) as {
      patient_id?: number;
      dentist_id?: number;
      starts_at?: string;
      ends_at?: string;
      reason?: string;
      notes?: string | null;
    };

    const patient = db.patients.find((p) => p.id === Number(body.patient_id ?? appt.patient_id));
    const dentist = db.users.find(
      (u) => u.id === Number(body.dentist_id ?? appt.dentist_id) && u.role === "dentist"
    );
    if (!patient || !dentist || !body.starts_at || !body.ends_at || !body.reason?.trim()) {
      return HttpResponse.json(
        { message: "Please complete all required appointment fields." },
        { status: 422 }
      );
    }

    const durationMins = Math.max(
      15,
      Math.round(
        (new Date(body.ends_at).getTime() - new Date(body.starts_at).getTime()) / 60_000
      )
    );
    const conflict = findDentistConflict(db.appointments, dentist.id, body.starts_at, body.ends_at, id);
    if (conflict) {
      const nextSlot = findNextFreeSlot(
        db.appointments,
        dentist.id,
        body.starts_at,
        durationMins,
        id
      );
      return HttpResponse.json(
        {
          message: `${dentist.name} already has an appointment with ${conflict.patient_name} from ${formatTime(conflict.starts_at)} to ${formatTime(conflict.ends_at)}.`,
          errors: { starts_at: ["Selected time overlaps with an existing booking."] },
          ...(nextSlot ? { next_free_slot: nextSlot } : {}),
        },
        { status: 409 }
      );
    }

    appt.patient_id = patient.id;
    appt.patient_name = patient.full_name;
    appt.patient_number = patient.patient_number;
    appt.dentist_id = dentist.id;
    appt.dentist_name = dentist.name;
    appt.starts_at = body.starts_at;
    appt.ends_at = body.ends_at;
    appt.reason = body.reason.trim();
    appt.notes = body.notes?.trim() || null;

    saveMockDb(db);
    return HttpResponse.json({ data: appt });
  }),

  http.patch("/api/v1/appointments/:id/status", async ({ params, request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();

    const db = loadMockDb();
    const id = Number(params.id);
    const appt = db.appointments.find((a) => a.id === id);
    if (!appt) {
      return HttpResponse.json({ message: "Appointment not found." }, { status: 404 });
    }

    const canEdit =
      can(user.role, "appointments.edit_all") ||
      (can(user.role, "appointments.edit_own") && appt.dentist_id === user.id);
    if (!canEdit) {
      return forbidden("You do not have permission to update this appointment's status.");
    }

    const body = (await request.json()) as { status?: AppointmentStatus; notes?: string };
    const visitOwned: AppointmentStatus[] = ["checked_in", "in_progress", "completed"];
    if (body.status && visitOwned.includes(body.status)) {
      return HttpResponse.json(
        { message: "Use the visit actions to check in, start, or complete an appointment." },
        { status: 409 }
      );
    }
    const allowed: AppointmentStatus[] = [
      "scheduled",
      "confirmed",
      "cancelled",
      "no_show",
    ];
    if (!body.status || !allowed.includes(body.status)) {
      return HttpResponse.json({ message: "Invalid appointment status." }, { status: 422 });
    }
    if (appt.status === "completed") {
      return HttpResponse.json(
        { message: "Cannot change appointment status because its current status is 'completed'." },
        { status: 409 }
      );
    }

    appt.status = body.status;
    if (body.notes !== undefined) {
      appt.notes = body.notes || null;
    }
    saveMockDb(db);
    return HttpResponse.json({ data: appt });
  }),

  http.post("/api/v1/appointments/:id/check-in", ({ params }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (user.role !== "admin" && user.role !== "receptionist") return forbidden();

    const db = loadMockDb();
    const id = Number(params.id);
    const appt = db.appointments.find((a) => a.id === id);
    if (!appt) {
      return HttpResponse.json({ message: "Appointment not found." }, { status: 404 });
    }
    const existing = (db.visits ?? []).find((v) => v.appointment_id === id && v.status !== "cancelled");
    if (existing) {
      if (existing.status === "left_without_being_seen") {
        return HttpResponse.json(
          { message: "This appointment was closed because the patient left without being seen." },
          { status: 409 }
        );
      }
      return HttpResponse.json({ data: existing }, { status: 200 });
    }
    if (appt.status !== "scheduled" && appt.status !== "confirmed") {
      return HttpResponse.json(
        { message: `Cannot check in appointment because its current status is '${appt.status}'.` },
        { status: 409 }
      );
    }

    const nowIso = new Date().toISOString();
    const nextId = Math.max(300, ...(db.visits ?? []).map((v) => v.id)) + 1;
    const visit: VisitSummary = {
      id: nextId,
      patient_id: appt.patient_id,
      patient_name: appt.patient_name,
      patient_number: appt.patient_number,
      appointment_id: appt.id,
      dentist_id: appt.dentist_id,
      dentist_name: appt.dentist_name,
      status: "waiting_for_doctor",
      source: "appointment",
      visited_at: nowIso,
      checked_in_at: nowIso,
      started_at: null,
      sent_to_billing_at: null,
      completed_at: null,
      left_at: null,
      status_reason: null,
      checked_in_by: user.id,
      waiting_minutes: 0,
      chief_complaint: appt.reason,
      diagnosis: null,
      treatment_notes: null,
      teeth_treated: null,
      follow_up_date: null,
    };
    db.visits = db.visits ?? [];
    db.visits.unshift(visit);
    appt.status = "checked_in";
    appt.visit_id = visit.id;
    appt.visit_status = visit.status;
    saveMockDb(db);
    return HttpResponse.json({ data: visit }, { status: 201 });
  }),

  /* ------------------------------------------------------------------------ */
  /* Clinical Records (Visits, Treatment Plans, Files, Services)              */
  /* ------------------------------------------------------------------------ */
  http.get("/api/v1/services", ({ request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    const db = loadMockDb();
    const url = new URL(request.url);
    const itemType = url.searchParams.get("item_type");
    const forWorkspace = url.searchParams.get("for_workspace") === "1" || url.searchParams.get("for_workspace") === "true";
    let services = db.services ?? [];
    if (itemType) {
      services = services.filter((s) => (s.item_type ?? "service") === itemType);
    }
    const includePrice = can(user.role, "billing.view") || (user.role === "dentist" && (forWorkspace || Boolean(itemType)));
    const data = includePrice
      ? services
      : services.map(({ default_price: _price, ...service }) => service);
    return HttpResponse.json({ data });
  }),

  http.get("/api/v1/patients/:id/visits", ({ params }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "clinical.records.view")) return forbidden();
    const db = loadMockDb();
    const list = (db.visits ?? [])
      .filter((v) => v.patient_id === Number(params.id))
      .sort((a, b) => b.visited_at.localeCompare(a.visited_at));
    return HttpResponse.json({ data: list });
  }),

  http.post("/api/v1/patients/:id/visits", async ({ params, request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (user.role === "accountant") return forbidden();
    if (user.role !== "admin") {
      return HttpResponse.json({ message: "Visits start from check-in." }, { status: 409 });
    }
    const patientId = Number(params.id);
    const body = (await request.json()) as {
      appointment_id?: number | null;
      visited_at?: string;
      chief_complaint?: string;
      diagnosis?: string;
      treatment_notes?: string;
      teeth_treated?: string | null;
      follow_up_date?: string | null;
      reason?: string;
    };

    if (!body.reason || body.reason.trim().length < 3) {
      return HttpResponse.json(
        { message: "A reason is required to record a historical visit." },
        { status: 422 }
      );
    }
    if (!body.chief_complaint?.trim() || !body.diagnosis?.trim() || !body.treatment_notes?.trim()) {
      return HttpResponse.json(
        { message: "Chief complaint, diagnosis, and treatment notes are required." },
        { status: 422 }
      );
    }

    const db = loadMockDb();
    const nextId = Math.max(300, ...(db.visits ?? []).map((v) => v.id)) + 1;
    const visitedAt = body.visited_at || new Date().toISOString();
    const created: VisitSummary = {
      id: nextId,
      patient_id: patientId,
      appointment_id: body.appointment_id ?? null,
      dentist_id: user.id,
      dentist_name: user.name,
      status: "completed",
      source: body.appointment_id ? "appointment" : "walk_in",
      visited_at: visitedAt,
      checked_in_at: visitedAt,
      started_at: visitedAt,
      sent_to_billing_at: null,
      completed_at: visitedAt,
      left_at: null,
      status_reason: body.reason.trim(),
      checked_in_by: user.id,
      waiting_minutes: 0,
      chief_complaint: body.chief_complaint.trim(),
      diagnosis: body.diagnosis.trim(),
      treatment_notes: body.treatment_notes.trim(),
      teeth_treated: body.teeth_treated?.trim() || null,
      follow_up_date: body.follow_up_date || null,
    };

    db.visits = db.visits ?? [];
    db.visits.unshift(created);
    const patient = db.patients.find((p) => p.id === patientId);
    if (patient) {
      patient.last_visit_at = created.visited_at;
    }
    saveMockDb(db);
    return HttpResponse.json({ data: created }, { status: 201 });
  }),

  http.get("/api/v1/visits/queue", ({ request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (user.role === "accountant") return forbidden();

    const db = loadMockDb();
    const url = new URL(request.url);
    const dateParam = url.searchParams.get("date");
    const statusFilter = url.searchParams.get("status");
    const toKampalaDate = (iso: string | null | undefined) => {
      if (!iso) return null;
      const ms = Date.parse(iso);
      return Number.isNaN(ms) ? iso.slice(0, 10) : new Date(ms + 3 * 3600_000).toISOString().slice(0, 10);
    };
    const todayKampala = toKampalaDate(new Date().toISOString())!;
    const targetDate = !dateParam || dateParam === "today" ? todayKampala : dateParam;
    const allVisits = (db.visits ?? []).filter(
      (v) => toKampalaDate(v.checked_in_at ?? v.visited_at) === targetDate
    );
    const counts: Record<string, number> = {
      awaiting_consultation_fee: 0,
      waiting_for_doctor: 0,
      with_doctor: 0,
      ready_for_billing: 0,
      awaiting_payment: 0,
      awaiting_medicine: 0,
      completed: 0,
      left_without_being_seen: 0,
      cancelled: 0,
    };
    for (const v of allVisits) {
      counts[v.status] = (counts[v.status] ?? 0) + 1;
    }

    if (user.role === "dentist") {
      const order: Record<string, number> = {
        waiting_for_doctor: 0,
        with_doctor: 1,
        awaiting_consultation_fee: 2,
      };
      const mine = allVisits
        .filter(
          (v) =>
            v.dentist_id === user.id &&
            (v.status === "awaiting_consultation_fee" ||
              v.status === "waiting_for_doctor" ||
              v.status === "with_doctor")
        )
        .sort((a, b) => (order[a.status] ?? 99) - (order[b.status] ?? 99));
      return HttpResponse.json({
        data: mine,
        meta: {
          date: targetDate,
          clinic_now: new Date().toISOString(),
          counts: {
            awaiting_consultation_fee: mine.filter((v) => v.status === "awaiting_consultation_fee").length,
            waiting_for_doctor: mine.filter((v) => v.status === "waiting_for_doctor").length,
            with_doctor: mine.filter((v) => v.status === "with_doctor").length,
          },
          walk_in_cutoff_minutes: db.settings.walk_in_cutoff_minutes ?? 0,
          on_duty_dentists: [],
          needs_review_count: 0,
          pending_waiver_count: 0,
        },
      });
    }

    const filtered =
      statusFilter && statusFilter !== "all"
        ? allVisits.filter((v) => v.status === statusFilter)
        : allVisits;
    const dentists = db.users
      .filter((u) => u.role === "dentist" && u.is_active)
      .map((d) => ({
        id: d.id,
        name: d.name,
        waiting_count: allVisits.filter((v) => v.dentist_id === d.id && v.status === "waiting_for_doctor").length,
        minutes_remaining: 60,
        boundary_at: null,
        boundary_label: null,
        walk_in_allowed: true,
        walk_in_blocked_reason: null,
      }));

    return HttpResponse.json({
      data: filtered,
      meta: {
        date: targetDate,
        clinic_now: new Date().toISOString(),
        counts,
        walk_in_cutoff_minutes: db.settings.walk_in_cutoff_minutes ?? 0,
        on_duty_dentists: dentists,
        clinic_status_message: null,
      },
    });
  }),

  http.post("/api/v1/visits/walk-in", async ({ request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (user.role !== "admin" && user.role !== "receptionist") return forbidden();

    const body = (await request.json()) as {
      patient_id?: number;
      dentist_id?: number;
      reason?: string | null;
    };
    const db = loadMockDb();
    const patient = db.patients.find((p) => p.id === Number(body.patient_id));
    const dentist = db.users.find((u) => u.id === Number(body.dentist_id) && u.role === "dentist" && u.is_active);
    if (!patient || !dentist) {
      return HttpResponse.json({ message: "Choose a valid patient and active dentist." }, { status: 422 });
    }
    const nowIso = new Date().toISOString();
    const nextApptId = Math.max(200, ...db.appointments.map((a) => a.id)) + 1;
    const nextVisitId = Math.max(300, ...(db.visits ?? []).map((v) => v.id)) + 1;
    const reasonText = body.reason?.trim() || "Walk-in visit";
    const visit: VisitSummary = {
      id: nextVisitId,
      patient_id: patient.id,
      patient_name: patient.full_name,
      patient_number: patient.patient_number,
      appointment_id: nextApptId,
      dentist_id: dentist.id,
      dentist_name: dentist.name,
      status: "waiting_for_doctor",
      source: "walk_in",
      visited_at: nowIso,
      checked_in_at: nowIso,
      started_at: null,
      sent_to_billing_at: null,
      completed_at: null,
      left_at: null,
      status_reason: null,
      checked_in_by: user.id,
      waiting_minutes: 0,
      chief_complaint: reasonText,
      diagnosis: null,
      treatment_notes: null,
      teeth_treated: null,
      follow_up_date: null,
    };
    db.visits = db.visits ?? [];
    db.visits.unshift(visit);
    saveMockDb(db);
    return HttpResponse.json({ data: visit }, { status: 201 });
  }),

  http.get("/api/v1/visits/:id", ({ params }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (user.role === "accountant") return forbidden();
    const db = loadMockDb();
    const visit = (db.visits ?? []).find((v) => v.id === Number(params.id));
    if (!visit) return HttpResponse.json({ message: "Visit not found." }, { status: 404 });
    if (user.role === "dentist" && visit.dentist_id !== user.id) return forbidden();
    return HttpResponse.json({ data: visit });
  }),

  http.put("/api/v1/visits/:id", async ({ params, request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "clinical.records.edit")) return forbidden();
    const db = loadMockDb();
    const visit = (db.visits ?? []).find((v) => v.id === Number(params.id));
    if (!visit) return HttpResponse.json({ message: "Visit not found." }, { status: 404 });
    if (user.role === "dentist" && visit.dentist_id !== user.id) return forbidden();
    const body = (await request.json()) as Partial<VisitSummary> & { edit_reason?: string };
    const isLocked = visit.status !== "with_doctor";
    if (isLocked && user.role !== "admin") {
      return HttpResponse.json(
        { message: `Clinical notes are locked because this visit's status is '${visit.status}'.` },
        { status: 409 }
      );
    }
    if (isLocked && user.role === "admin" && (!body.edit_reason || body.edit_reason.trim().length < 3)) {
      return HttpResponse.json({ message: "A reason is required to edit a locked visit." }, { status: 422 });
    }
    Object.assign(visit, {
      chief_complaint: body.chief_complaint ?? visit.chief_complaint,
      diagnosis: body.diagnosis ?? visit.diagnosis,
      treatment_notes: body.treatment_notes ?? visit.treatment_notes,
      teeth_treated: body.teeth_treated !== undefined ? body.teeth_treated : visit.teeth_treated,
      follow_up_date: body.follow_up_date !== undefined ? body.follow_up_date : visit.follow_up_date,
    });
    saveMockDb(db);
    return HttpResponse.json({ data: visit });
  }),

  http.post("/api/v1/visits/:id/start", ({ params }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    const db = loadMockDb();
    const visit = (db.visits ?? []).find((v) => v.id === Number(params.id));
    if (!visit) return HttpResponse.json({ message: "Visit not found." }, { status: 404 });
    if (visit.status !== "waiting_for_doctor") {
      return HttpResponse.json(
        { message: `Cannot move visit to 'with_doctor' because its current status is '${visit.status}'.` },
        { status: 409 }
      );
    }
    if (user.role !== "admin" && !(user.role === "dentist" && visit.dentist_id === user.id)) return forbidden();
    visit.status = "with_doctor";
    visit.started_at = new Date().toISOString();
    saveMockDb(db);
    return HttpResponse.json({ data: visit });
  }),

  http.post("/api/v1/visits/:id/send-to-billing", async ({ params, request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    const db = loadMockDb();
    const visit = (db.visits ?? []).find((v) => v.id === Number(params.id));
    if (!visit) return HttpResponse.json({ message: "Visit not found." }, { status: 404 });
    if (visit.status !== "with_doctor") {
      return HttpResponse.json(
        { message: `Cannot move visit to 'ready_for_billing' because its current status is '${visit.status}'.` },
        { status: 409 }
      );
    }
    if (user.role !== "admin" && !(user.role === "dentist" && visit.dentist_id === user.id)) return forbidden();
    let body: { confirm_empty?: boolean } = {};
    try {
      body = (await request.json()) as { confirm_empty?: boolean };
    } catch {
      body = {};
    }
    if (!visit.diagnosis?.trim()) {
      return HttpResponse.json(
        { message: "Please record a diagnosis before sending to billing." },
        { status: 422 }
      );
    }
    const services = visit.services ?? [];
    const rxItems = visit.prescription?.items ?? [];
    if (services.length === 0 && rxItems.length === 0 && !body.confirm_empty) {
      return HttpResponse.json(
        {
          code: "confirm_empty_required",
          message: "No services or medicines were recorded. Send anyway?",
        },
        { status: 422 }
      );
    }
    visit.status = "ready_for_billing";
    visit.sent_to_billing_at = new Date().toISOString();
    saveMockDb(db);
    const servicesTotal = services.reduce((sum, s) => sum + s.line_total, 0);
    const clinicMedTotal = rxItems.filter((i) => i.supplied_by_clinic).reduce((sum, i) => sum + i.line_total, 0);
    return HttpResponse.json({
      data: visit,
      summary: {
        services_count: services.length,
        services_total: servicesTotal,
        medicines_count: rxItems.length,
        clinic_medicines_count: rxItems.filter((i) => i.supplied_by_clinic).length,
        medicines_total: clinicMedTotal,
        estimated_total: servicesTotal + clinicMedTotal,
      },
    });
  }),

  http.get("/api/v1/visits/:id/services", ({ params }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (user.role === "accountant") return forbidden();
    const db = loadMockDb();
    const visit = (db.visits ?? []).find((v) => v.id === Number(params.id));
    if (!visit) return HttpResponse.json({ message: "Visit not found." }, { status: 404 });
    return HttpResponse.json({ data: visit.services ?? [] });
  }),

  http.post("/api/v1/visits/:id/services", async ({ params, request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (user.role !== "admin" && user.role !== "dentist") return forbidden();
    const db = loadMockDb();
    const visit = (db.visits ?? []).find((v) => v.id === Number(params.id));
    if (!visit) return HttpResponse.json({ message: "Visit not found." }, { status: 404 });
    const body = (await request.json()) as { service_id?: number; tooth_number?: string | null; quantity?: number };
    const svc = (db.services ?? []).find((s) => s.id === Number(body.service_id));
    if (!svc || (svc.item_type ?? "service") !== "service") {
      return HttpResponse.json({ message: "Only active clinical services can be recorded here." }, { status: 422 });
    }
    const qty = Math.max(1, Number(body.quantity ?? 1));
    const unitPrice = svc.default_price ?? 0;
    const item = {
      id: Date.now(),
      visit_id: visit.id,
      service_id: svc.id,
      description: svc.name,
      tooth_number: body.tooth_number || null,
      quantity: qty,
      unit_price: unitPrice,
      line_total: qty * unitPrice,
      treatment_plan_item_id: null,
      billed_invoice_id: null,
      is_billed: false,
    };
    visit.services = [...(visit.services ?? []), item];
    saveMockDb(db);
    return HttpResponse.json({ data: item }, { status: 201 });
  }),

  http.delete("/api/v1/visits/:id/services/:vsId", ({ params }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (user.role !== "admin" && user.role !== "dentist") return forbidden();
    const db = loadMockDb();
    const visit = (db.visits ?? []).find((v) => v.id === Number(params.id));
    if (!visit) return HttpResponse.json({ message: "Visit not found." }, { status: 404 });
    visit.services = (visit.services ?? []).filter((s) => s.id !== Number(params.vsId));
    saveMockDb(db);
    return HttpResponse.json({ message: "Service removed." });
  }),

  http.put("/api/v1/visits/:id/prescription", async ({ params, request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (user.role !== "admin" && user.role !== "dentist") return forbidden();
    const db = loadMockDb();
    const visit = (db.visits ?? []).find((v) => v.id === Number(params.id));
    if (!visit) return HttpResponse.json({ message: "Visit not found." }, { status: 404 });
    const body = (await request.json()) as { notes?: string | null };
    visit.prescription = visit.prescription ?? {
      id: Date.now(),
      visit_id: visit.id,
      patient_id: visit.patient_id,
      dentist_id: visit.dentist_id,
      notes: null,
      printed_at: null,
      items: [],
    };
    visit.prescription.notes = body.notes ?? null;
    saveMockDb(db);
    return HttpResponse.json({ data: visit.prescription });
  }),

  http.post("/api/v1/visits/:id/prescription/items", async ({ params, request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (user.role !== "admin" && user.role !== "dentist") return forbidden();
    const db = loadMockDb();
    const visit = (db.visits ?? []).find((v) => v.id === Number(params.id));
    if (!visit) return HttpResponse.json({ message: "Visit not found." }, { status: 404 });
    const body = (await request.json()) as {
      service_id?: number | null;
      medicine_name?: string;
      strength?: string | null;
      unit?: string | null;
      dose?: string;
      frequency?: string;
      duration_days?: number | null;
      quantity?: number;
      instructions?: string | null;
      supplied_by_clinic?: boolean;
    };
    const svc = body.service_id ? (db.services ?? []).find((s) => s.id === Number(body.service_id)) : null;
    const supplied = svc ? Boolean(body.supplied_by_clinic ?? !svc.out_of_stock) : false;
    const qty = Math.max(1, Number(body.quantity ?? 1));
    const unitPrice = supplied && svc ? (svc.default_price ?? 0) : 0;
    visit.prescription = visit.prescription ?? {
      id: Date.now(),
      visit_id: visit.id,
      patient_id: visit.patient_id,
      dentist_id: visit.dentist_id,
      notes: null,
      printed_at: null,
      items: [],
    };
    const item = {
      id: Date.now() + 1,
      prescription_id: visit.prescription.id,
      service_id: svc?.id ?? null,
      medicine_name: svc ? svc.name : (body.medicine_name ?? "").trim(),
      strength: svc ? svc.strength ?? null : body.strength ?? null,
      unit: svc ? svc.unit ?? null : body.unit ?? null,
      dose: body.dose ?? "",
      frequency: body.frequency ?? "",
      duration_days: body.duration_days ?? null,
      quantity: qty,
      instructions: body.instructions ?? null,
      supplied_by_clinic: supplied,
      unit_price: unitPrice,
      line_total: unitPrice * qty,
      billed_invoice_id: null,
    };
    visit.prescription.items = [...visit.prescription.items, item];
    saveMockDb(db);
    return HttpResponse.json({ data: item, prescription: visit.prescription }, { status: 201 });
  }),

  http.delete("/api/v1/visits/:id/prescription/items/:itemId", ({ params }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (user.role !== "admin" && user.role !== "dentist") return forbidden();
    const db = loadMockDb();
    const visit = (db.visits ?? []).find((v) => v.id === Number(params.id));
    if (!visit || !visit.prescription) return HttpResponse.json({ message: "Not found." }, { status: 404 });
    visit.prescription.items = visit.prescription.items.filter((i) => i.id !== Number(params.itemId));
    saveMockDb(db);
    return HttpResponse.json({ message: "Medicine removed." });
  }),

  http.post("/api/v1/visits/:id/leave", async ({ params, request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (user.role !== "admin" && user.role !== "receptionist") return forbidden();
    const body = (await request.json()) as { reason?: string };
    if (!body.reason || body.reason.trim().length < 2) {
      return HttpResponse.json({ message: "A reason is required." }, { status: 422 });
    }
    const db = loadMockDb();
    const visit = (db.visits ?? []).find((v) => v.id === Number(params.id));
    if (!visit) return HttpResponse.json({ message: "Visit not found." }, { status: 404 });
    if (visit.status !== "waiting_for_doctor" && visit.status !== "awaiting_consultation_fee") {
      return HttpResponse.json({ message: `Cannot mark visit as left from '${visit.status}'.` }, { status: 409 });
    }
    visit.status = "left_without_being_seen";
    visit.left_at = new Date().toISOString();
    visit.status_reason = body.reason.trim();
    saveMockDb(db);
    return HttpResponse.json({ data: visit });
  }),

  http.post("/api/v1/visits/:id/undo-check-in", async ({ params, request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (user.role !== "admin" && user.role !== "receptionist") return forbidden();
    const body = (await request.json()) as { reason?: string };
    if (!body.reason || body.reason.trim().length < 2) {
      return HttpResponse.json({ message: "A reason is required." }, { status: 422 });
    }
    const db = loadMockDb();
    const visit = (db.visits ?? []).find((v) => v.id === Number(params.id));
    if (!visit) return HttpResponse.json({ message: "Visit not found." }, { status: 404 });
    if (visit.status !== "waiting_for_doctor" && visit.status !== "awaiting_consultation_fee") {
      return HttpResponse.json({ message: `Cannot undo check-in from '${visit.status}'.` }, { status: 409 });
    }
    visit.status = "cancelled";
    visit.status_reason = body.reason.trim();
    saveMockDb(db);
    return HttpResponse.json({ data: visit });
  }),

  http.post("/api/v1/visits/:id/reassign", async ({ params, request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (user.role !== "admin" && user.role !== "receptionist") return forbidden();
    const body = (await request.json()) as { dentist_id?: number };
    const db = loadMockDb();
    const visit = (db.visits ?? []).find((v) => v.id === Number(params.id));
    if (!visit) return HttpResponse.json({ message: "Visit not found." }, { status: 404 });
    if (visit.status !== "waiting_for_doctor" && visit.status !== "awaiting_consultation_fee") {
      return HttpResponse.json({ message: `Cannot reassign from '${visit.status}'.` }, { status: 409 });
    }
    const dentist = db.users.find((u) => u.id === Number(body.dentist_id) && u.role === "dentist" && u.is_active);
    if (!dentist) {
      return HttpResponse.json({ message: "Selected user is not an active dentist." }, { status: 422 });
    }
    visit.dentist_id = dentist.id;
    visit.dentist_name = dentist.name;
    saveMockDb(db);
    return HttpResponse.json({ data: visit });
  }),

  http.post("/api/v1/visits/:id/consultation/preview-coverage", async ({ params, request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (user.role !== "admin" && user.role !== "receptionist") return forbidden();
    const body = (await request.json()) as { patient_insurance_id?: number };
    const db = loadMockDb();
    const visit = (db.visits ?? []).find((v) => v.id === Number(params.id));
    if (!visit) return HttpResponse.json({ message: "Visit not found." }, { status: 404 });
    const pi = (db.patientInsurances ?? []).find((i) => i.id === Number(body.patient_insurance_id));
    const provider = pi ? (db.insuranceProviders ?? []).find((p) => p.id === pi.insurance_provider_id) : null;
    const fee = visit.consultation_fee_amount ?? 50000;
    const covered = provider ? provider.covers_consultation !== false : false;
    const copay = pi?.copay_percent_override ?? provider?.default_copay_percent ?? 0;
    const insurerTotal = covered ? Math.floor((fee * (100 - copay)) / 100) : 0;
    const patientTotal = fee - insurerTotal;
    return HttpResponse.json({
      data: {
        mode: "computed",
        applied: true,
        patient_insurance_id: pi?.id ?? null,
        insurance_provider_id: provider?.id ?? null,
        provider_name: provider?.name ?? null,
        member_number: pi?.member_number ?? null,
        copay_percent: copay,
        subtotal: fee,
        insurer_total: insurerTotal,
        patient_share_before_discount: patientTotal,
        discount_amount: 0,
        patient_total: patientTotal,
        consultation_covered: covered,
        not_covered_message: covered
          ? null
          : "Consultation is not covered by this insurer; the patient pays the full fee.",
        lines: [
          {
            kind: "consultation",
            description: "General Dental Consultation",
            quantity: 1,
            unit_price: fee,
            line_total: fee,
            coverage_status: covered ? "covered" : "excluded",
            insurer_amount: insurerTotal,
            patient_amount: patientTotal,
          },
        ],
      },
    });
  }),

  http.post("/api/v1/visits/:id/consultation/insurance-clear", async ({ params, request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (user.role !== "admin" && user.role !== "receptionist") return forbidden();
    const body = (await request.json()) as { patient_insurance_id?: number; card_seen?: boolean };
    if (!body.card_seen) {
      return HttpResponse.json(
        { message: "Please confirm that you have seen the patient's insurance card." },
        { status: 422 }
      );
    }
    const db = loadMockDb();
    const visit = (db.visits ?? []).find((v) => v.id === Number(params.id));
    if (!visit) return HttpResponse.json({ message: "Visit not found." }, { status: 404 });
    if (visit.status !== "awaiting_consultation_fee") {
      return HttpResponse.json({ message: `Visit status is '${visit.status}'.` }, { status: 409 });
    }
    const pi = (db.patientInsurances ?? []).find(
      (i) => i.id === Number(body.patient_insurance_id) && i.patient_id === visit.patient_id
    );
    const provider = pi
      ? (db.insuranceProviders ?? []).find((p) => p.id === pi.insurance_provider_id)
      : null;
    const todayIso = getClinicTodayIso();
    if (!pi || !pi.is_active) {
      return HttpResponse.json({ message: "This insurance policy is inactive." }, { status: 422 });
    }
    if (!provider || !provider.is_active) {
      return HttpResponse.json({ message: "The insurance provider is inactive." }, { status: 422 });
    }
    if (!pi.member_number.trim()) {
      return HttpResponse.json({ message: "Member number is missing." }, { status: 422 });
    }
    if ((pi.verification_status ?? "unverified") !== "verified") {
      return HttpResponse.json({ message: "This insurance policy has not been verified yet." }, { status: 422 });
    }
    if (pi.valid_to && todayIso > pi.valid_to) {
      return HttpResponse.json({ message: `Policy expired on ${pi.valid_to}.` }, { status: 422 });
    }
    if (provider.covers_consultation === false) {
      return HttpResponse.json(
        { message: "Consultation is not covered by this insurer; the patient pays the full fee." },
        { status: 422 }
      );
    }
    const fee = visit.consultation_fee_amount ?? 50000;
    const copay = pi.copay_percent_override ?? provider.default_copay_percent ?? 0;
    const insurerShare = Math.floor((fee * (100 - copay)) / 100);
    const patientShare = fee - insurerShare;
    visit.patient_insurance_id = pi.id;
    visit.insurance_card_seen_at = new Date().toISOString();
    visit.consultation_insurance_amount = insurerShare;
    visit.consultation_insurance_provider_name = provider.name;
    visit.consultation_balance = patientShare;
    if (patientShare === 0) {
      visit.status = "waiting_for_doctor";
      visit.consultation_cleared_via = "insurance";
      visit.consultation_cleared_at = new Date().toISOString();
      visit.consultation_invoice_status = "paid";
    }
    saveMockDb(db);
    return HttpResponse.json({ data: visit });
  }),

  http.post("/api/v1/visits/:id/consultation/remove-insurance", async ({ params, request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (user.role !== "admin" && user.role !== "receptionist") return forbidden();
    const body = (await request.json()) as { reason?: string };
    if (!body.reason || body.reason.trim().length < 3) {
      return HttpResponse.json({ message: "A reason is required to remove insurance." }, { status: 422 });
    }
    const db = loadMockDb();
    const visit = (db.visits ?? []).find((v) => v.id === Number(params.id));
    if (!visit) return HttpResponse.json({ message: "Visit not found." }, { status: 404 });
    visit.consultation_insurance_amount = 0;
    visit.consultation_insurance_provider_name = null;
    visit.consultation_balance = visit.consultation_fee_amount ?? 50000;
    visit.patient_insurance_id = null;
    visit.insurance_card_seen_at = null;
    saveMockDb(db);
    return HttpResponse.json({ data: visit });
  }),

  http.post("/api/v1/visits/:id/consultation/revert-clearance", async ({ params, request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (user.role !== "admin" && user.role !== "receptionist") return forbidden();
    const body = (await request.json()) as { reason?: string };
    if (!body.reason || body.reason.trim().length < 3) {
      return HttpResponse.json({ message: "A reason is required to revert insurance clearance." }, { status: 422 });
    }
    const db = loadMockDb();
    const visit = (db.visits ?? []).find((v) => v.id === Number(params.id));
    if (!visit) return HttpResponse.json({ message: "Visit not found." }, { status: 404 });
    if (visit.status !== "waiting_for_doctor" || visit.consultation_cleared_via !== "insurance") {
      return HttpResponse.json(
        { message: `Cannot revert clearance when status is '${visit.status}'.` },
        { status: 409 }
      );
    }
    visit.status = "awaiting_consultation_fee";
    visit.consultation_cleared_via = null;
    visit.consultation_cleared_at = null;
    visit.consultation_balance = visit.consultation_fee_amount ?? 50000;
    visit.consultation_invoice_status = "issued";
    saveMockDb(db);
    return HttpResponse.json({ data: visit });
  }),

  http.post("/api/v1/visits/:id/consultation/waive", async ({ params, request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (user.role !== "admin") return forbidden();
    const body = (await request.json()) as { reason?: string };
    if (!body.reason || body.reason.trim().length < 5) {
      return HttpResponse.json({ message: "Waiver reason must be at least 5 characters." }, { status: 422 });
    }
    const db = loadMockDb();
    const visit = (db.visits ?? []).find((v) => v.id === Number(params.id));
    if (!visit) return HttpResponse.json({ message: "Visit not found." }, { status: 404 });
    if (visit.status !== "awaiting_consultation_fee") {
      return HttpResponse.json({ message: `Visit status is '${visit.status}'.` }, { status: 409 });
    }
    visit.status = "waiting_for_doctor";
    visit.consultation_cleared_via = "waiver";
    visit.consultation_cleared_at = new Date().toISOString();
    visit.status_reason = body.reason.trim();
    visit.consultation_balance = 0;
    visit.consultation_invoice_status = "void";
    saveMockDb(db);
    return HttpResponse.json({ data: visit });
  }),

  http.post("/api/v1/visits/:id/consultation/waiver-request", async ({ params, request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (user.role === "accountant") return forbidden();
    const body = (await request.json()) as { reason?: string };
    if (!body.reason || body.reason.trim().length < 3) {
      return HttpResponse.json({ message: "Reason is required." }, { status: 422 });
    }
    const db = loadMockDb();
    const visit = (db.visits ?? []).find((v) => v.id === Number(params.id));
    if (!visit) return HttpResponse.json({ message: "Visit not found." }, { status: 404 });
    db.waiverRequests = db.waiverRequests ?? [];
    if (db.waiverRequests.some((r) => r.visit_id === visit.id && r.status === "pending")) {
      return HttpResponse.json({ message: "There is already a pending waiver request for this visit." }, { status: 409 });
    }
    const nextId = Math.max(0, ...db.waiverRequests.map((r) => r.id)) + 1;
    const reqItem = {
      id: nextId,
      visit_id: visit.id,
      patient_id: visit.patient_id,
      patient_name: visit.patient_name ?? "",
      patient_number: visit.patient_number ?? "",
      dentist_name: visit.dentist_name,
      consultation_fee_amount: visit.consultation_fee_amount ?? 50000,
      consultation_invoice_number: visit.consultation_invoice_number ?? null,
      requested_by: user.id,
      requested_by_name: user.name,
      reason: body.reason.trim(),
      status: "pending" as const,
      decided_by: null,
      decided_by_name: null,
      decided_at: null,
      decision_note: null,
      created_at: new Date().toISOString(),
    };
    db.waiverRequests.unshift(reqItem);
    visit.pending_waiver_request = {
      id: reqItem.id,
      reason: reqItem.reason,
      requested_by: reqItem.requested_by,
      requested_by_name: reqItem.requested_by_name,
      created_at: reqItem.created_at,
    };
    saveMockDb(db);
    return HttpResponse.json({ data: reqItem }, { status: 201 });
  }),

  http.get("/api/v1/waiver-requests", ({ request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (user.role !== "admin") return forbidden();
    const db = loadMockDb();
    const url = new URL(request.url);
    const status = url.searchParams.get("status");
    const all = db.waiverRequests ?? [];
    const list = status ? all.filter((r) => r.status === status) : all;
    return HttpResponse.json({
      data: list,
      meta: {
        count: list.length,
        pending_count: all.filter((r) => r.status === "pending").length,
      },
    });
  }),

  http.post("/api/v1/waiver-requests/:id/approve", async ({ params }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (user.role !== "admin") return forbidden();
    const db = loadMockDb();
    const reqItem = (db.waiverRequests ?? []).find((r) => r.id === Number(params.id));
    if (!reqItem) return HttpResponse.json({ message: "Not found." }, { status: 404 });
    reqItem.status = "approved";
    reqItem.decided_by = user.id;
    reqItem.decided_by_name = user.name;
    reqItem.decided_at = new Date().toISOString();
    const visit = (db.visits ?? []).find((v) => v.id === reqItem.visit_id);
    if (visit) {
      visit.status = "waiting_for_doctor";
      visit.consultation_cleared_via = "waiver";
      visit.consultation_cleared_at = new Date().toISOString();
      visit.pending_waiver_request = null;
    }
    saveMockDb(db);
    return HttpResponse.json({ data: { waiver_request: reqItem, visit } });
  }),

  http.post("/api/v1/waiver-requests/:id/reject", async ({ params, request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (user.role !== "admin") return forbidden();
    const body = (await request.json()) as { note?: string };
    if (!body.note?.trim()) {
      return HttpResponse.json({ message: "Decision note is required." }, { status: 422 });
    }
    const db = loadMockDb();
    const reqItem = (db.waiverRequests ?? []).find((r) => r.id === Number(params.id));
    if (!reqItem) return HttpResponse.json({ message: "Not found." }, { status: 404 });
    reqItem.status = "rejected";
    reqItem.decided_by = user.id;
    reqItem.decided_by_name = user.name;
    reqItem.decided_at = new Date().toISOString();
    reqItem.decision_note = body.note.trim();
    const visit = (db.visits ?? []).find((v) => v.id === reqItem.visit_id);
    if (visit) visit.pending_waiver_request = null;
    saveMockDb(db);
    return HttpResponse.json({ data: reqItem });
  }),

  http.get("/api/v1/visits/needs-attention", () => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (user.role !== "admin") return forbidden();
    const db = loadMockDb();
    const needingReview = (db.visits ?? [])
      .filter((v) => v.needs_admin_review)
      .map((v) => ({
        visit_id: v.id,
        patient_id: v.patient_id,
        patient_name: v.patient_name ?? "",
        patient_number: v.patient_number ?? "",
        dentist_name: v.dentist_name,
        date: v.left_at ?? v.checked_in_at,
        invoice_id: v.consultation_invoice_id ?? null,
        invoice_number: v.consultation_invoice_number ?? null,
        amount_paid: v.consultation_amount_paid ?? 0,
        payment_id: null,
        receipt_number: null,
        review_note: v.review_note ?? null,
      }));
    return HttpResponse.json({
      data: {
        stale_open: [],
        needing_review: needingReview,
        closed_with_balance: [],
        total_count: needingReview.length,
      },
    });
  }),

  http.get("/api/v1/visits/:id/bill", ({ params }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (user.role !== "admin" && user.role !== "receptionist") return forbidden();
    const db = loadMockDb();
    const visit = (db.visits ?? []).find((v) => v.id === Number(params.id));
    if (!visit) return HttpResponse.json({ message: "Visit not found." }, { status: 404 });
    const services = visit.services ?? [];
    const meds = (visit.prescription?.items ?? []).filter((m) => m.supplied_by_clinic);
    const previewLines = [
      ...services.map((s) => ({
        kind: "service" as const,
        source_id: s.id,
        service_id: s.service_id,
        treatment_plan_item_id: s.treatment_plan_item_id,
        description: s.description,
        tooth_number: s.tooth_number,
        quantity: s.quantity,
        unit_price: s.unit_price,
        line_total: s.line_total,
      })),
      ...meds.map((m) => ({
        kind: "medicine" as const,
        source_id: m.id,
        service_id: m.service_id,
        treatment_plan_item_id: null,
        description: `${m.medicine_name}${m.strength ? " " + m.strength : ""}`,
        tooth_number: null,
        quantity: m.quantity,
        unit_price: m.unit_price,
        line_total: m.line_total,
      })),
    ];
    const subtotal = previewLines.reduce((s, l) => s + l.line_total, 0);
    const patientPolicies = (db.patientInsurances ?? [])
      .filter((pi) => pi.patient_id === visit.patient_id)
      .map((pi) => {
        const provider = (db.insuranceProviders ?? []).find((p) => p.id === pi.insurance_provider_id);
        const effCopay = pi.copay_percent_override ?? provider?.default_copay_percent ?? 0;
        return {
          id: pi.id,
          provider_id: pi.insurance_provider_id,
          provider_name: provider?.name ?? pi.provider_name,
          member_number: pi.member_number,
          is_active: pi.is_active,
          provider_is_active: provider?.is_active ?? false,
          effective_copay_percent: effCopay,
          provider_default_copay_percent: provider?.default_copay_percent ?? 0,
          verification_status: pi.verification_status ?? "unverified",
          eligibility: pi.eligibility ?? { eligible: pi.verification_status === "verified", reason: null, message: null },
        };
      });
    const eligiblePolicies = patientPolicies.filter((p) => p.eligibility?.eligible);
    const selectedPolicyId =
      visit.patient_insurance_id && eligiblePolicies.some((p) => p.id === visit.patient_insurance_id)
        ? visit.patient_insurance_id
        : eligiblePolicies.length === 1
          ? eligiblePolicies[0].id
          : null;

    return HttpResponse.json({
      data: {
        mode: visit.status === "ready_for_billing" ? "preview" : "issued",
        visit: {
          id: visit.id,
          patient_id: visit.patient_id,
          patient_name: visit.patient_name ?? "",
          patient_number: visit.patient_number ?? "",
          dentist_id: visit.dentist_id,
          dentist_name: visit.dentist_name,
          status: visit.status,
          source: visit.source,
          checked_in_at: visit.checked_in_at,
          sent_to_billing_at: visit.sent_to_billing_at,
          billing_issued_at: visit.billing_issued_at ?? null,
          billing_issued_by_name: null,
          completed_at: visit.completed_at,
          returned_to_doctor_count: visit.returned_to_doctor_count ?? 0,
          closed_with_balance: Boolean(visit.closed_with_balance),
          closed_with_balance_reason: visit.closed_with_balance_reason ?? null,
          medicine_released_early: Boolean(visit.medicine_released_early),
          medicine_released_early_by_name: null,
          medicine_released_early_reason: visit.medicine_released_early_reason ?? null,
          consultation_cleared_via: visit.consultation_cleared_via ?? null,
          patient_insurance_id: visit.patient_insurance_id ?? null,
          insurance_card_seen_at: visit.insurance_card_seen_at ?? null,
          insurance_card_seen_by_name: visit.insurance_card_seen_at ? "Nakato Brenda" : null,
          prescription_id: visit.prescription?.id ?? null,
        },
        preview_lines: previewLines,
        eligible_policies: eligiblePolicies,
        selected_policy_id: selectedPolicyId,
        card_already_seen: Boolean(visit.insurance_card_seen_at && visit.patient_insurance_id),
        consultation_invoice: null,
        treatment_invoice: null,
        combined: {
          consultation_subtotal: 0,
          consultation_total: 0,
          consultation_paid: 0,
          consultation_balance: 0,
          treatment_subtotal: subtotal,
          treatment_discount: 0,
          treatment_insurance: 0,
          treatment_total: subtotal,
          treatment_paid: 0,
          treatment_balance: subtotal,
          combined_total: subtotal,
          combined_paid: 0,
          combined_balance: subtotal,
        },
        patient_insurances: patientPolicies,
        discount_approval_limit: db.settings.discount_approval_limit ?? 50000,
        invoice_due_days: db.settings.invoice_due_days ?? 14,
        default_due_date: new Date(Date.now() + 14 * 86400_000).toISOString().slice(0, 10),
        medicines: meds.map((m) => ({
          ...m,
          collection_status: m.collection_status ?? "pending",
          handed_over_at: m.handed_over_at ?? null,
          handed_over_by_name: null,
          not_collected_reason: m.not_collected_reason ?? null,
          not_collected_by_name: null,
        })),
        external_medicines_count: (visit.prescription?.items ?? []).filter((m) => !m.supplied_by_clinic).length,
      },
    });
  }),

  http.post("/api/v1/visits/:id/billing/preview-coverage", async ({ params, request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (user.role !== "admin" && user.role !== "receptionist") return forbidden();
    const body = (await request.json()) as { patient_insurance_id?: number | null; discount_amount?: number };
    const db = loadMockDb();
    const visit = (db.visits ?? []).find((v) => v.id === Number(params.id));
    if (!visit) return HttpResponse.json({ message: "Visit not found." }, { status: 404 });
    const services = visit.services ?? [];
    const meds = (visit.prescription?.items ?? []).filter((m) => m.supplied_by_clinic);
    const lines = [
      ...services.map((s) => ({
        kind: "service" as const,
        source_id: s.id,
        service_id: s.service_id,
        description: s.description,
        quantity: s.quantity,
        unit_price: s.unit_price,
        line_total: s.line_total,
      })),
      ...meds.map((m) => ({
        kind: "medicine" as const,
        source_id: m.id,
        service_id: m.service_id,
        description: `${m.medicine_name}${m.strength ? " " + m.strength : ""}`,
        quantity: m.quantity,
        unit_price: m.unit_price,
        line_total: m.line_total,
      })),
    ];
    const pi = body.patient_insurance_id
      ? (db.patientInsurances ?? []).find((i) => i.id === Number(body.patient_insurance_id))
      : null;
    const provider = pi ? (db.insuranceProviders ?? []).find((p) => p.id === pi.insurance_provider_id) : null;
    const copay = pi ? (pi.copay_percent_override ?? provider?.default_copay_percent ?? 0) : null;
    const rules = provider ? (db.insurerServiceRules ?? []).filter((r) => r.insurance_provider_id === provider.id) : [];

    let subtotal = 0;
    let insurerTotal = 0;
    const computedLines = lines.map((l) => {
      subtotal += l.line_total;
      if (!pi || !provider) {
        return { ...l, coverage_status: "not_applicable", insurer_amount: 0, patient_amount: l.line_total };
      }
      const svc = l.service_id ? db.services.find((s) => s.id === l.service_id) : null;
      const svcRule = svc ? rules.find((r) => r.service_id === svc.id) : undefined;
      const catRule = !svcRule && svc ? rules.find((r) => !r.service_id && (r.category ?? "").toLowerCase() === svc.category.toLowerCase()) : undefined;
      const matched = svcRule ?? catRule;
      const covered = matched
        ? matched.coverage === "covered"
        : l.kind === "medicine"
          ? provider.covers_medicines !== false
          : true;
      const insAmt = covered ? Math.floor((l.line_total * (100 - (copay ?? 0))) / 100) : 0;
      insurerTotal += insAmt;
      return {
        ...l,
        coverage_status: covered ? "covered" : "excluded",
        insurer_amount: insAmt,
        patient_amount: l.line_total - insAmt,
      };
    });
    const discount = Math.max(0, Math.round(body.discount_amount ?? 0));
    const patientShareBefore = subtotal - insurerTotal;
    if (discount > patientShareBefore) {
      return HttpResponse.json({ message: "Discount cannot exceed the patient's share." }, { status: 422 });
    }
    return HttpResponse.json({
      data: {
        mode: pi ? "computed" : "self_pay",
        applied: Boolean(pi),
        patient_insurance_id: pi?.id ?? null,
        insurance_provider_id: provider?.id ?? null,
        provider_name: provider?.name ?? null,
        member_number: pi?.member_number ?? null,
        copay_percent: copay,
        subtotal,
        insurer_total: insurerTotal,
        patient_share_before_discount: patientShareBefore,
        discount_amount: discount,
        patient_total: patientShareBefore - discount,
        lines: computedLines,
      },
    });
  }),

  http.get("/api/v1/visits/:id/insurance-form", () => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (user.role === "dentist") return forbidden();
    return HttpResponse.json({
      data: {
        needed: false,
        insurer_total: 0,
        form_status: "not_needed",
        bill_changed_since_print: false,
        patient_age_on_visit: 30,
        patient_adult_age: 18,
        patient_is_minor: false,
        form: null,
      },
    });
  }),

  http.get("/api/v1/insurance-forms", () => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (user.role === "dentist") return forbidden();
    return HttpResponse.json({ data: [], meta: { count: 0, status: "unsigned", total_insurer_amount: 0 } });
  }),

  http.post("/api/v1/invoices/preview-coverage", async ({ request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    const body = (await request.json()) as {
      patient_insurance_id?: number | null;
      discount_amount?: number;
      items?: Array<{ description: string; quantity: number; unit_price: number }>;
    };
    const db = loadMockDb();
    const pi = body.patient_insurance_id
      ? (db.patientInsurances ?? []).find((i) => i.id === Number(body.patient_insurance_id))
      : null;
    const provider = pi ? (db.insuranceProviders ?? []).find((p) => p.id === pi.insurance_provider_id) : null;
    const copay = pi ? (pi.copay_percent_override ?? provider?.default_copay_percent ?? 0) : null;
    let subtotal = 0;
    let insurerTotal = 0;
    const lines = (body.items ?? []).map((it) => {
      const lt = it.quantity * it.unit_price;
      subtotal += lt;
      const insAmt = pi ? Math.floor((lt * (100 - (copay ?? 0))) / 100) : 0;
      insurerTotal += insAmt;
      return {
        ...it,
        line_total: lt,
        coverage_status: pi ? "covered" : "not_applicable",
        insurer_amount: insAmt,
        patient_amount: lt - insAmt,
      };
    });
    const discount = Math.max(0, Math.round(body.discount_amount ?? 0));
    return HttpResponse.json({
      data: {
        mode: pi ? "computed" : "self_pay",
        applied: Boolean(pi),
        patient_insurance_id: pi?.id ?? null,
        insurance_provider_id: provider?.id ?? null,
        provider_name: provider?.name ?? null,
        member_number: pi?.member_number ?? null,
        copay_percent: copay,
        subtotal,
        insurer_total: insurerTotal,
        patient_share_before_discount: subtotal - insurerTotal,
        discount_amount: discount,
        patient_total: Math.max(0, subtotal - insurerTotal - discount),
        lines,
      },
    });
  }),

  http.post("/api/v1/visits/:id/return-to-doctor", async ({ params, request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (user.role !== "admin" && user.role !== "receptionist") return forbidden();
    const body = (await request.json()) as { reason?: string };
    if (!body.reason || body.reason.trim().length < 3) {
      return HttpResponse.json({ message: "Reason is required." }, { status: 422 });
    }
    const db = loadMockDb();
    const visit = (db.visits ?? []).find((v) => v.id === Number(params.id));
    if (!visit) return HttpResponse.json({ message: "Not found." }, { status: 404 });
    visit.status = "with_doctor";
    visit.returned_to_doctor_count = (visit.returned_to_doctor_count ?? 0) + 1;
    saveMockDb(db);
    return HttpResponse.json({ data: visit });
  }),

  http.post("/api/v1/visits/:id/close-with-balance", async ({ params, request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (user.role !== "admin") return forbidden();
    const body = (await request.json()) as { reason?: string };
    const db = loadMockDb();
    const visit = (db.visits ?? []).find((v) => v.id === Number(params.id));
    if (!visit) return HttpResponse.json({ message: "Not found." }, { status: 404 });
    visit.status = "completed";
    visit.closed_with_balance = true;
    visit.closed_with_balance_reason = body.reason?.trim() ?? null;
    saveMockDb(db);
    return HttpResponse.json({ data: visit });
  }),

  http.post("/api/v1/visits/:id/medicines/release-early", async ({ params, request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (user.role !== "admin") return forbidden();
    const body = (await request.json()) as { reason?: string };
    const db = loadMockDb();
    const visit = (db.visits ?? []).find((v) => v.id === Number(params.id));
    if (!visit) return HttpResponse.json({ message: "Not found." }, { status: 404 });
    visit.medicine_released_early = true;
    visit.medicine_released_early_reason = body.reason?.trim() ?? null;
    saveMockDb(db);
    return HttpResponse.json({ data: visit });
  }),

  http.get("/api/v1/visits/needing-review", () => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (user.role !== "admin") return forbidden();
    const db = loadMockDb();
    const list = (db.visits ?? [])
      .filter((v) => v.needs_admin_review)
      .map((v) => ({
        visit_id: v.id,
        patient_id: v.patient_id,
        patient_name: v.patient_name ?? "",
        patient_number: v.patient_number ?? "",
        dentist_name: v.dentist_name,
        date: v.left_at ?? v.checked_in_at,
        invoice_id: v.consultation_invoice_id ?? null,
        invoice_number: v.consultation_invoice_number ?? null,
        amount_paid: v.consultation_amount_paid ?? 0,
        payment_id: null,
        receipt_number: null,
        review_note: v.review_note ?? null,
      }));
    return HttpResponse.json({ data: list, meta: { count: list.length } });
  }),

  http.post("/api/v1/visits/:id/resolve-review", async ({ params, request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (user.role !== "admin") return forbidden();
    const body = (await request.json()) as { note?: string };
    const db = loadMockDb();
    const visit = (db.visits ?? []).find((v) => v.id === Number(params.id));
    if (!visit) return HttpResponse.json({ message: "Not found." }, { status: 404 });
    visit.needs_admin_review = false;
    visit.review_note = body.note?.trim() ?? visit.review_note;
    saveMockDb(db);
    return HttpResponse.json({ data: visit });
  }),

  http.get("/api/v1/reports/consultation-exceptions", ({ request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (user.role !== "admin" && user.role !== "accountant") return forbidden();
    const url = new URL(request.url);
    const from = url.searchParams.get("from") ?? "";
    const to = url.searchParams.get("to") ?? "";
    const db = loadMockDb();
    const rows = (db.visits ?? [])
      .filter(
        (v) =>
          v.consultation_cleared_via === "insurance" ||
          v.consultation_cleared_via === "waiver"
      )
      .map((v) => ({
        visit_id: v.id,
        date: v.consultation_cleared_at ?? v.checked_in_at,
        patient_id: v.patient_id,
        patient_name: v.patient_name ?? "",
        patient_number: v.patient_number ?? "",
        invoice_id: v.consultation_invoice_id ?? null,
        invoice_number: v.consultation_invoice_number ?? null,
        amount: v.consultation_fee_amount ?? 50000,
        method: v.consultation_cleared_via as "insurance" | "waiver",
        detail: v.status_reason ?? "Consultation exception",
        actor_id: user.id,
        actor_name: v.consultation_cleared_by_name ?? user.name,
      }));
    const insRows = rows.filter((r) => r.method === "insurance");
    const wavRows = rows.filter((r) => r.method === "waiver");
    return HttpResponse.json({
      data: {
        from,
        to,
        rows,
        totals: {
          insurance_count: insRows.length,
          insurance_total: insRows.reduce((s, r) => s + r.amount, 0),
          waiver_count: wavRows.length,
          waiver_total: wavRows.reduce((s, r) => s + r.amount, 0),
          total_count: rows.length,
          total_amount: rows.reduce((s, r) => s + r.amount, 0),
        },
      },
    });
  }),

  http.get("/api/v1/patients/:id/treatment-plans", ({ params }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "clinical.records.view")) return forbidden();
    const db = loadMockDb();
    const list = (db.treatmentPlans ?? []).filter((p) => p.patient_id === Number(params.id));
    return HttpResponse.json({ data: list.map((plan) => planForRole(plan, user.role)) });
  }),

  http.post("/api/v1/patients/:id/treatment-plans", async ({ params, request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "clinical.records.edit")) {
      return forbidden("Only Dentists and Admins can create treatment plans.");
    }
    const patientId = Number(params.id);
    const body = (await request.json()) as {
      title?: string;
      notes?: string | null;
      items?: Array<{
        service_id?: number | null;
        tooth_number?: string | null;
        description: string;
        quantity: number;
        unit_price?: number;
      }>;
    };

    if (!body.title?.trim()) {
      return HttpResponse.json({ message: "Enter a treatment plan title." }, { status: 422 });
    }

    const db = loadMockDb();
    db.treatmentPlans = db.treatmentPlans ?? [];
    const nextPlanId = Math.max(400, ...db.treatmentPlans.map((p) => p.id)) + 1;
    let nextItemId =
      Math.max(4000, ...db.treatmentPlans.flatMap((p) => p.items.map((i) => i.id))) + 1;

    const created = {
      id: nextPlanId,
      patient_id: patientId,
      dentist_id: user.id,
      dentist_name: user.name,
      title: body.title.trim(),
      status: "proposed" as TreatmentPlanStatus,
      notes: body.notes?.trim() || null,
      created_at: new Date().toISOString(),
      items: (body.items ?? []).map((it) => ({
        id: nextItemId++,
        treatment_plan_id: nextPlanId,
        service_id: it.service_id ?? null,
        tooth_number: it.tooth_number?.trim() || null,
        description: it.description.trim(),
        quantity: Math.max(1, Math.round(it.quantity)),
        unit_price: can(user.role, "billing.view")
          ? Math.max(0, Math.round(it.unit_price ?? 0))
          : db.services.find((service) => service.id === it.service_id)?.default_price ?? 0,
        status: "planned" as const,
        completed_at: null,
        visit_id: null,
        billed_invoice_id: null,
      })),
    };

    db.treatmentPlans.unshift(created);
    saveMockDb(db);
    return HttpResponse.json({ data: planForRole(created, user.role) }, { status: 201 });
  }),

  http.put("/api/v1/treatment-plans/:id", async ({ params, request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "clinical.records.edit")) return forbidden();

    const db = loadMockDb();
    const plan = (db.treatmentPlans ?? []).find((p) => p.id === Number(params.id));
    if (!plan) return HttpResponse.json({ message: "Treatment plan not found." }, { status: 404 });

    const body = (await request.json()) as { status?: TreatmentPlanStatus };
    if (body.status) plan.status = body.status;
    saveMockDb(db);
    return HttpResponse.json({ data: planForRole(plan, user.role) });
  }),

  http.post("/api/v1/treatment-plans/:id/items", async ({ params, request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "clinical.records.edit")) return forbidden();

    const db = loadMockDb();
    const plan = (db.treatmentPlans ?? []).find((p) => p.id === Number(params.id));
    if (!plan) return HttpResponse.json({ message: "Treatment plan not found." }, { status: 404 });

    const body = (await request.json()) as {
      service_id?: number | null;
      tooth_number?: string | null;
      description?: string;
      quantity?: number;
      unit_price?: number;
    };
    if (!body.description?.trim()) {
      return HttpResponse.json({ message: "Enter an item description." }, { status: 422 });
    }

    const nextItemId =
      Math.max(4000, ...db.treatmentPlans.flatMap((p) => p.items.map((i) => i.id))) + 1;
    const item = {
      id: nextItemId,
      treatment_plan_id: plan.id,
      service_id: body.service_id ?? null,
      tooth_number: body.tooth_number?.trim() || null,
      description: body.description.trim(),
      quantity: Math.max(1, Math.round(body.quantity ?? 1)),
      unit_price: can(user.role, "billing.view")
        ? Math.max(0, Math.round(body.unit_price ?? 0))
        : db.services.find((service) => service.id === body.service_id)?.default_price ?? 0,
      status: "planned" as const,
      completed_at: null,
      visit_id: null,
      billed_invoice_id: null,
    };
    plan.items.push(item);
    saveMockDb(db);
    return HttpResponse.json({ data: planItemForRole(item, user.role) }, { status: 201 });
  }),

  http.patch("/api/v1/treatment-plan-items/:id/complete", async ({ params, request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "clinical.records.edit")) return forbidden();

    const db = loadMockDb();
    const itemId = Number(params.id);
    const body = (await request.json().catch(() => ({}))) as { visit_id?: number | null };

    for (const plan of db.treatmentPlans ?? []) {
      const item = plan.items.find((i) => i.id === itemId);
      if (item) {
        item.status = "completed";
        item.completed_at = new Date().toISOString();
        item.visit_id = body.visit_id ?? null;
        if (plan.items.every((i) => i.status !== "planned")) {
          plan.status = "completed";
        } else if (plan.status === "proposed" || plan.status === "accepted") {
          plan.status = "in_progress";
        }
        saveMockDb(db);
        return HttpResponse.json({ data: planItemForRole(item, user.role) });
      }
    }
    return HttpResponse.json({ message: "Treatment plan item not found." }, { status: 404 });
  }),

  http.patch("/api/v1/treatment-plan-items/:id/cancel", ({ params }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "clinical.records.edit")) return forbidden();

    const db = loadMockDb();
    const itemId = Number(params.id);
    for (const plan of db.treatmentPlans ?? []) {
      const item = plan.items.find((i) => i.id === itemId);
      if (item) {
        item.status = "cancelled";
        saveMockDb(db);
        return HttpResponse.json({ data: planItemForRole(item, user.role) });
      }
    }
    return HttpResponse.json({ message: "Treatment plan item not found." }, { status: 404 });
  }),

  http.get("/api/v1/patients/:id/files", ({ params }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "files.view")) return forbidden();
    const db = loadMockDb();
    const list = (db.patientFiles ?? [])
      .filter((f) => f.patient_id === Number(params.id))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    return HttpResponse.json({ data: list });
  }),

  http.post("/api/v1/patients/:id/files", async ({ params, request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    const body = (await request.json()) as {
      category?: FileCategory;
      original_name?: string;
      mime_type?: string;
      size?: number;
      description?: string | null;
      visit_id?: number | null;
      preview_url?: string;
    };

    const category = body.category ?? "document";
    const isClinicalUpload = category === "xray" || category === "photo";
    if (isClinicalUpload && !can(user.role, "files.upload_clinical")) {
      return forbidden("Only Dentists and Admins can upload X-rays and clinical photos.");
    }
    if (!isClinicalUpload && !can(user.role, "files.upload_document")) {
      return forbidden("You do not have permission to upload patient files.");
    }
    if ((body.size ?? 0) > 10 * 1024 * 1024) {
      return HttpResponse.json({ message: "File exceeds the 10 MB maximum size limit." }, { status: 422 });
    }

    const db = loadMockDb();
    db.patientFiles = db.patientFiles ?? [];
    const nextId = Math.max(600, ...db.patientFiles.map((f) => f.id)) + 1;
    const created = {
      id: nextId,
      patient_id: Number(params.id),
      visit_id: body.visit_id ?? null,
      category,
      original_name: body.original_name || "uploaded-file",
      mime_type: body.mime_type || "application/octet-stream",
      size: body.size ?? 0,
      uploaded_by: user.id,
      uploaded_by_name: user.name,
      description: body.description?.trim() || null,
      preview_url: body.preview_url || "",
      created_at: new Date().toISOString(),
    };
    db.patientFiles.unshift(created);
    saveMockDb(db);
    return HttpResponse.json({ data: created }, { status: 201 });
  }),

  http.delete("/api/v1/files/:id", ({ params }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "files.delete")) return forbidden();
    const db = loadMockDb();
    db.patientFiles = (db.patientFiles ?? []).filter((f) => f.id !== Number(params.id));
    saveMockDb(db);
    return new HttpResponse(null, { status: 204 });
  }),

  /* ------------------------------------------------------------------------ */
  /* Billing, Invoices, Payments, Services & Insurance                        */
  /* ------------------------------------------------------------------------ */
  http.post("/api/v1/services", async ({ request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "billing.manage_catalog")) return forbidden();
    const body = (await request.json()) as {
      code?: string;
      name?: string;
      category?: string;
      item_type?: "service" | "medicine" | "consultation";
      strength?: string | null;
      unit?: string | null;
      out_of_stock?: boolean;
      default_price?: number;
      is_active?: boolean;
    };
    if (!body.name?.trim() || !body.code?.trim()) {
      return HttpResponse.json({ message: "Service code and name are required." }, { status: 422 });
    }
    const db = loadMockDb();
    const nextId = Math.max(0, ...(db.services ?? []).map((s) => s.id)) + 1;
    const created = {
      id: nextId,
      code: body.code.trim().toUpperCase(),
      name: body.name.trim(),
      category: body.category?.trim() || "General",
      item_type: body.item_type ?? "service",
      strength: body.strength?.trim() || null,
      unit: body.unit?.trim() || null,
      out_of_stock: Boolean(body.out_of_stock ?? false),
      default_price: Math.max(0, Math.round(body.default_price ?? 0)),
      is_active: body.is_active ?? true,
    };
    db.services.push(created);
    saveMockDb(db);
    return HttpResponse.json({ data: created }, { status: 201 });
  }),

  http.put("/api/v1/services/:id", async ({ params, request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "billing.manage_catalog")) return forbidden();
    const db = loadMockDb();
    const svc = (db.services ?? []).find((s) => s.id === Number(params.id));
    if (!svc) return HttpResponse.json({ message: "Service not found." }, { status: 404 });
    const body = (await request.json()) as Partial<typeof svc>;
    Object.assign(svc, body);
    saveMockDb(db);
    return HttpResponse.json({ data: svc });
  }),

  http.patch("/api/v1/services/:id/out-of-stock", async ({ params, request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (user.role !== "admin" && user.role !== "accountant" && user.role !== "receptionist") return forbidden();
    const db = loadMockDb();
    const svc = (db.services ?? []).find((s) => s.id === Number(params.id));
    if (!svc) return HttpResponse.json({ message: "Service not found." }, { status: 404 });
    const body = (await request.json()) as { out_of_stock?: boolean };
    svc.out_of_stock = Boolean(body.out_of_stock);
    saveMockDb(db);
    return HttpResponse.json({ data: svc });
  }),

  http.get("/api/v1/insurance-providers", ({ request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "billing.view")) return forbidden();
    const db = loadMockDb();
    const url = new URL(request.url);
    const activeParam = url.searchParams.get("is_active");
    let rows = (db.insuranceProviders ?? []).map((p) => ({
      ...p,
      service_rules_count: (db.insurerServiceRules ?? []).filter(
        (r) => r.insurance_provider_id === p.id
      ).length,
    }));
    if (activeParam !== null) {
      const want = activeParam === "true" || activeParam === "1";
      rows = rows.filter((p) => Boolean(p.is_active) === want);
    }
    return HttpResponse.json({ data: rows });
  }),

  http.post("/api/v1/insurance-providers", async ({ request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "billing.manage_catalog")) return forbidden();
    const body = (await request.json()) as Record<string, unknown>;
    const name = String(body.name ?? "").trim();
    const contact = String(body.contact ?? "").trim();
    if (!name || !contact) {
      return HttpResponse.json(
        { message: "Provider name and contact phone are required." },
        { status: 422 }
      );
    }
    const db = loadMockDb();
    db.insuranceProviders = db.insuranceProviders ?? [];
    const nextId = Math.max(0, ...db.insuranceProviders.map((p) => p.id)) + 1;
    const created = {
      id: nextId,
      name,
      contact,
      notes: typeof body.notes === "string" ? body.notes.trim() || null : null,
      is_active: body.is_active !== undefined ? Boolean(body.is_active) : true,
      covers_consultation:
        body.covers_consultation !== undefined ? Boolean(body.covers_consultation) : true,
      default_copay_percent: Number(body.default_copay_percent ?? 0),
      covers_medicines:
        body.covers_medicines !== undefined ? Boolean(body.covers_medicines) : true,
      claim_submission_method: (body.claim_submission_method as "email" | "portal" | "hand_delivery" | "other" | null) ?? null,
      claim_email: typeof body.claim_email === "string" ? body.claim_email.trim() || null : null,
      portal_url: typeof body.portal_url === "string" ? body.portal_url.trim() || null : null,
      payment_terms_days:
        body.payment_terms_days !== undefined && body.payment_terms_days !== null
          ? Number(body.payment_terms_days)
          : null,
      claim_notes: typeof body.claim_notes === "string" ? body.claim_notes.trim() || null : null,
      service_rules_count: 0,
    };
    db.insuranceProviders.push(created);
    saveMockDb(db);
    return HttpResponse.json({ data: created }, { status: 201 });
  }),

  http.put("/api/v1/insurance-providers/:id", async ({ params, request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "billing.manage_catalog")) return forbidden();
    const db = loadMockDb();
    const provider = (db.insuranceProviders ?? []).find((p) => p.id === Number(params.id));
    if (!provider) return HttpResponse.json({ message: "Provider not found." }, { status: 404 });
    const body = (await request.json()) as Partial<typeof provider>;
    Object.assign(provider, body);
    saveMockDb(db);
    return HttpResponse.json({ data: provider });
  }),

  http.get("/api/v1/insurance-providers/:id/service-rules", ({ params }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "billing.view")) return forbidden();
    const db = loadMockDb();
    const pid = Number(params.id);
    const rules = (db.insurerServiceRules ?? [])
      .filter((r) => r.insurance_provider_id === pid)
      .map((r) => {
        const svc = r.service_id ? db.services.find((s) => s.id === r.service_id) : null;
        return {
          ...r,
          service_code: svc?.code ?? r.service_code ?? null,
          service_name: svc?.name ?? r.service_name ?? null,
        };
      });
    return HttpResponse.json({ data: rules });
  }),

  http.post("/api/v1/insurance-providers/:id/service-rules", async ({ params, request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "billing.manage_catalog")) return forbidden();
    const pid = Number(params.id);
    const body = (await request.json()) as {
      service_id?: number | null;
      category?: string | null;
      coverage?: "covered" | "excluded";
      notes?: string | null;
    };
    const serviceId = body.service_id ? Number(body.service_id) : null;
    const category = body.category?.trim() || null;
    if ((serviceId === null && category === null) || (serviceId !== null && category !== null)) {
      return HttpResponse.json(
        { message: "Set either a specific service or a service category, not both." },
        { status: 422 }
      );
    }
    const db = loadMockDb();
    db.insurerServiceRules = db.insurerServiceRules ?? [];
    const duplicate = db.insurerServiceRules.find(
      (r) =>
        r.insurance_provider_id === pid &&
        (serviceId !== null
          ? r.service_id === serviceId
          : r.service_id === null && (r.category ?? "").toLowerCase() === (category ?? "").toLowerCase())
    );
    if (duplicate) {
      return HttpResponse.json({ message: "A matching rule already exists for this provider." }, { status: 409 });
    }
    const svc = serviceId ? db.services.find((s) => s.id === serviceId) : null;
    const nextId = Math.max(0, ...db.insurerServiceRules.map((r) => r.id)) + 1;
    const created = {
      id: nextId,
      insurance_provider_id: pid,
      service_id: serviceId,
      service_code: svc?.code ?? null,
      service_name: svc?.name ?? null,
      category,
      coverage: body.coverage ?? "covered",
      notes: body.notes?.trim() || null,
    };
    db.insurerServiceRules.push(created);
    saveMockDb(db);
    return HttpResponse.json({ data: created }, { status: 201 });
  }),

  http.delete("/api/v1/insurance-providers/:id/service-rules/:ruleId", ({ params }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "billing.manage_catalog")) return forbidden();
    const db = loadMockDb();
    db.insurerServiceRules = (db.insurerServiceRules ?? []).filter(
      (r) => !(r.insurance_provider_id === Number(params.id) && r.id === Number(params.ruleId))
    );
    saveMockDb(db);
    return new HttpResponse(null, { status: 204 });
  }),

  http.get("/api/v1/insurance-providers/:id/service-rules/resolve", ({ params, request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "billing.view")) return forbidden();
    const pid = Number(params.id);
    const serviceId = Number(new URL(request.url).searchParams.get("service_id"));
    const db = loadMockDb();
    const svc = db.services.find((s) => s.id === serviceId);
    if (!svc) return HttpResponse.json({ message: "Service not found." }, { status: 422 });
    const rules = (db.insurerServiceRules ?? []).filter((r) => r.insurance_provider_id === pid);
    const svcRule = rules.find((r) => r.service_id === svc.id);
    const catRule = !svcRule
      ? rules.find(
          (r) => r.service_id === null && (r.category ?? "").toLowerCase() === svc.category.toLowerCase()
        )
      : undefined;
    const matched = svcRule ?? catRule ?? null;
    const source = svcRule ? "service" : catRule ? "category" : "default";
    return HttpResponse.json({
      data: {
        insurance_provider_id: pid,
        service_id: svc.id,
        service_name: svc.name,
        service_category: svc.category,
        coverage: matched ? matched.coverage : "covered",
        source,
        rule_id: matched ? matched.id : null,
        notes: matched ? matched.notes : null,
      },
    });
  }),

  http.get("/api/v1/patients/:id/insurances", ({ params }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "billing.view")) return forbidden();
    const db = loadMockDb();
    const todayIso = getClinicTodayIso();
    const list = (db.patientInsurances ?? [])
      .filter((pi) => pi.patient_id === Number(params.id))
      .map((pi) => {
        const provider = (db.insuranceProviders ?? []).find(
          (p) => p.id === pi.insurance_provider_id
        );
        const memberMissing = !pi.member_number.trim();
        let eligibility: NonNullable<typeof pi.eligibility> = {
          eligible: true,
          reason: null,
          message: null,
        };
        if (!pi.is_active) {
          eligibility = { eligible: false, reason: "inactive_policy", message: "This insurance policy is inactive." };
        } else if (!provider || !provider.is_active) {
          eligibility = { eligible: false, reason: "inactive_provider", message: "The insurance provider is inactive." };
        } else if (memberMissing) {
          eligibility = { eligible: false, reason: "member_number_missing", message: "Member number is missing." };
        } else if ((pi.verification_status ?? "unverified") === "rejected") {
          eligibility = { eligible: false, reason: "rejected", message: "Insurance verification was rejected." };
        } else if ((pi.verification_status ?? "unverified") !== "verified") {
          eligibility = { eligible: false, reason: "unverified", message: "This insurance policy has not been verified yet." };
        } else if (pi.valid_from && todayIso < pi.valid_from) {
          eligibility = { eligible: false, reason: "not_yet_valid", message: `Policy is not valid until ${pi.valid_from}.` };
        } else if (pi.valid_to && todayIso > pi.valid_to) {
          eligibility = { eligible: false, reason: "expired", message: `Policy expired on ${pi.valid_to}.` };
        }
        return {
          ...pi,
          provider_name: provider?.name ?? pi.provider_name,
          provider_is_active: provider?.is_active ?? false,
          covers_consultation: provider?.covers_consultation ?? true,
          member_number_missing: memberMissing,
          eligibility,
        };
      });
    return HttpResponse.json({ data: list });
  }),

  http.post("/api/v1/patients/:id/insurances", async ({ params, request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "billing.create_invoice")) return forbidden();
    const body = (await request.json()) as Record<string, unknown>;
    const db = loadMockDb();
    const provider = (db.insuranceProviders ?? []).find(
      (p) => p.id === Number(body.insurance_provider_id)
    );
    const memberNumber = String(body.member_number ?? "").trim();
    if (!memberNumber) {
      return HttpResponse.json({ message: "Member number is required." }, { status: 422 });
    }
    if (!provider || !provider.is_active) {
      return HttpResponse.json(
        { message: "The selected insurance provider is inactive." },
        { status: 422 }
      );
    }
    db.patientInsurances = db.patientInsurances ?? [];
    const existing = db.patientInsurances.find(
      (pi) =>
        pi.patient_id === Number(params.id) &&
        pi.insurance_provider_id === provider.id &&
        pi.is_active
    );
    if (existing) {
      return HttpResponse.json(
        {
          message: `This patient already has an active policy with ${provider.name}.`,
          existing_policy_id: existing.id,
        },
        { status: 409 }
      );
    }
    const nextId = Math.max(0, ...db.patientInsurances.map((pi) => pi.id)) + 1;
    const created = {
      id: nextId,
      patient_id: Number(params.id),
      insurance_provider_id: provider.id,
      provider_name: provider.name,
      provider_is_active: provider.is_active,
      covers_consultation: provider.covers_consultation ?? true,
      member_number: memberNumber,
      member_number_missing: false,
      policy_number: typeof body.policy_number === "string" ? body.policy_number.trim() || null : null,
      coverage_notes: typeof body.coverage_notes === "string" ? body.coverage_notes.trim() || null : null,
      relationship_to_principal: (body.relationship_to_principal as "self" | "spouse" | "child" | "parent" | "other") ?? "self",
      principal_name: typeof body.principal_name === "string" ? body.principal_name.trim() || null : null,
      principal_member_number: typeof body.principal_member_number === "string" ? body.principal_member_number.trim() || null : null,
      employer_name: typeof body.employer_name === "string" ? body.employer_name.trim() || null : null,
      scheme_name: typeof body.scheme_name === "string" ? body.scheme_name.trim() || null : null,
      valid_from: typeof body.valid_from === "string" ? body.valid_from || null : null,
      valid_to: typeof body.valid_to === "string" ? body.valid_to || null : null,
      copay_percent_override:
        body.copay_percent_override !== undefined && body.copay_percent_override !== null
          ? Number(body.copay_percent_override)
          : null,
      verification_status: "unverified" as const,
      verified_by: null,
      verified_by_name: null,
      verified_at: null,
      verification_note: null,
      is_active: true,
      eligibility: {
        eligible: false,
        reason: "unverified" as const,
        message: "This insurance policy has not been verified yet.",
      },
    };
    db.patientInsurances.push(created);
    saveMockDb(db);
    return HttpResponse.json({ data: created }, { status: 201 });
  }),

  http.put("/api/v1/patients/:id/insurances/:insId", async ({ params, request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "billing.create_invoice")) return forbidden();
    const db = loadMockDb();
    const policy = (db.patientInsurances ?? []).find(
      (pi) => pi.id === Number(params.insId) && pi.patient_id === Number(params.id)
    );
    if (!policy) return HttpResponse.json({ message: "Policy not found." }, { status: 404 });
    const body = (await request.json()) as Record<string, unknown>;
    const sensitive = [
      "insurance_provider_id",
      "member_number",
      "valid_from",
      "valid_to",
      "relationship_to_principal",
      "principal_name",
      "principal_member_number",
    ] as const;
    const changedSensitive =
      policy.verification_status === "verified" &&
      sensitive.some((k) => k in body && (body[k] ?? null) !== ((policy as unknown as Record<string, unknown>)[k] ?? null));

    Object.assign(policy, body);
    if (changedSensitive) {
      policy.verification_status = "unverified";
      policy.verified_by = null;
      policy.verified_by_name = null;
      policy.verified_at = null;
      policy.verification_note = null;
    }
    saveMockDb(db);
    return HttpResponse.json({ data: policy });
  }),

  http.post("/api/v1/patients/:id/insurances/:insId/verify", async ({ params, request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "billing.create_invoice")) return forbidden();
    const body = (await request.json()) as { note?: string };
    if (!body.note || body.note.trim().length < 5) {
      return HttpResponse.json({ message: "Verification note must be at least 5 characters." }, { status: 422 });
    }
    const db = loadMockDb();
    const policy = (db.patientInsurances ?? []).find(
      (pi) => pi.id === Number(params.insId) && pi.patient_id === Number(params.id)
    );
    if (!policy) return HttpResponse.json({ message: "Policy not found." }, { status: 404 });
    if (!policy.member_number.trim()) {
      return HttpResponse.json({ message: "Member number is required before verification." }, { status: 422 });
    }
    policy.verification_status = "verified";
    policy.verified_by = user.id;
    policy.verified_by_name = user.name;
    policy.verified_at = new Date().toISOString();
    policy.verification_note = body.note.trim();
    policy.eligibility = { eligible: true, reason: null, message: null };
    saveMockDb(db);
    return HttpResponse.json({ data: policy });
  }),

  http.post("/api/v1/patients/:id/insurances/:insId/reject-verification", async ({ params, request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "billing.create_invoice")) return forbidden();
    const body = (await request.json()) as { note?: string };
    if (!body.note || body.note.trim().length < 3) {
      return HttpResponse.json({ message: "A note is required when rejecting verification." }, { status: 422 });
    }
    const db = loadMockDb();
    const policy = (db.patientInsurances ?? []).find(
      (pi) => pi.id === Number(params.insId) && pi.patient_id === Number(params.id)
    );
    if (!policy) return HttpResponse.json({ message: "Policy not found." }, { status: 404 });
    policy.verification_status = "rejected";
    policy.verified_by = user.id;
    policy.verified_by_name = user.name;
    policy.verified_at = new Date().toISOString();
    policy.verification_note = body.note.trim();
    policy.eligibility = { eligible: false, reason: "rejected", message: "Insurance verification was rejected." };
    saveMockDb(db);
    return HttpResponse.json({ data: policy });
  }),

  http.get("/api/v1/invoices", ({ request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "billing.view")) return forbidden();

    const url = new URL(request.url);
    const search = (url.searchParams.get("search") ?? "").trim().toLowerCase();
    const patientId = url.searchParams.get("patient_id");
    const status = url.searchParams.get("status") ?? "all";
    const invoiceType = url.searchParams.get("invoice_type") ?? "all";
    const outstandingOnly = url.searchParams.get("outstanding_only") === "true";
    const insuredOnly = url.searchParams.get("insured_only") === "true";
    const page = Math.max(1, Number(url.searchParams.get("page") ?? 1));
    const perPage = Math.min(100, Math.max(1, Number(url.searchParams.get("per_page") ?? 20)));

    const db = loadMockDb();
    let list = [...db.invoices];
    if (patientId) list = list.filter((i) => i.patient_id === Number(patientId));
    if (status !== "all") list = list.filter((i) => i.status === status);
    if (invoiceType !== "all") list = list.filter((i) => (i.invoice_type ?? "general") === invoiceType);
    if (outstandingOnly) list = list.filter((i) => i.balance > 0 && i.status !== "void" && i.status !== "abandoned");
    if (insuredOnly) list = list.filter((i) => i.insurance_amount > 0);
    if (search) {
      list = list.filter(
        (i) =>
          i.invoice_number.toLowerCase().includes(search) ||
          i.patient_name.toLowerCase().includes(search) ||
          i.patient_number.toLowerCase().includes(search)
      );
    }
    list.sort((a, b) => b.issued_at.localeCompare(a.issued_at));

    const total = list.length;
    const start = (page - 1) * perPage;
    return HttpResponse.json({
      data: list.slice(start, start + perPage),
      meta: {
        current_page: page,
        per_page: perPage,
        total,
        last_page: Math.max(1, Math.ceil(total / perPage)),
      },
    });
  }),

  http.get("/api/v1/invoices/:id", ({ params }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "billing.view")) return forbidden();
    const db = loadMockDb();
    const inv = db.invoices.find((i) => i.id === Number(params.id));
    if (!inv) return HttpResponse.json({ message: "Invoice not found." }, { status: 404 });
    return HttpResponse.json({ data: inv });
  }),

  http.post("/api/v1/invoices", async ({ request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "billing.create_invoice")) return forbidden();

    const body = (await request.json()) as {
      patient_id?: number;
      due_date?: string;
      discount_amount?: number;
      discount_reason?: string | null;
      insurance_amount?: number;
      insurance_provider_name?: string | null;
      items?: Array<{
        service_id?: number | null;
        treatment_plan_item_id?: number | null;
        description: string;
        tooth_number?: string | null;
        quantity: number;
        unit_price: number;
      }>;
    };

    const db = loadMockDb();
    const patient = db.patients.find((p) => p.id === Number(body.patient_id));
    if (!patient || !body.items || body.items.length === 0) {
      return HttpResponse.json(
        { message: "Select a patient and add at least one line item." },
        { status: 422 }
      );
    }

    // Prevent double billing of any treatment plan item
    for (const item of body.items) {
      if (item.treatment_plan_item_id) {
        const alreadyBilled = db.invoices.some(
          (inv) =>
            inv.status !== "void" &&
            inv.items.some((li) => li.treatment_plan_item_id === item.treatment_plan_item_id)
        );
        if (alreadyBilled) {
          return HttpResponse.json(
            {
              message: `Treatment plan item "${item.description}" has already been billed on another invoice.`,
            },
            { status: 409 }
          );
        }
      }
    }

    const discountAmt = Math.max(0, Math.round(body.discount_amount ?? 0));
    if (discountAmt > 0 && !body.discount_reason?.trim()) {
      return HttpResponse.json(
        { message: "Enter a reason when applying a discount." },
        { status: 422 }
      );
    }
    if (requiresDiscountApproval(discountAmt, db.settings.discount_approval_limit, user.role)) {
      return HttpResponse.json(
        {
          message: `Discounts above UGX ${db.settings.discount_approval_limit.toLocaleString("en-UG")} require Admin or Accountant approval.`,
        },
        { status: 403 }
      );
    }

    const math = calculateInvoiceTotals({
      items: body.items,
      discountAmount: discountAmt,
      insuranceAmount: body.insurance_amount ?? 0,
      amountPaid: 0,
    });

    const nextId = Math.max(248, ...db.invoices.map((i) => i.id)) + 1;
    const invoiceNumber = `INV-${String(nextId).padStart(6, "0")}`;
    let nextLineId = Math.max(10, ...db.invoices.flatMap((i) => i.items.map((l) => l.id))) + 1;

    const created = {
      id: nextId,
      invoice_number: invoiceNumber,
      patient_id: patient.id,
      patient_name: patient.full_name,
      patient_number: patient.patient_number,
      visit_id: null,
      issued_at: new Date().toISOString(),
      due_date: body.due_date || "2026-12-22",
      subtotal: math.subtotal,
      discount_amount: math.discount_amount,
      discount_reason: body.discount_reason?.trim() || null,
      insurance_amount: math.insurance_amount,
      insurance_provider_name: body.insurance_provider_name || null,
      total: math.total,
      amount_paid: 0,
      balance: math.balance,
      status: math.status,
      items: body.items.map((li) => ({
        id: nextLineId++,
        service_id: li.service_id ?? null,
        treatment_plan_item_id: li.treatment_plan_item_id ?? null,
        description: li.description.trim(),
        tooth_number: li.tooth_number?.trim() || null,
        quantity: Math.max(1, Math.round(li.quantity)),
        unit_price: Math.max(0, Math.round(li.unit_price)),
        line_total: calculateLineTotal(li.quantity, li.unit_price),
      })),
      payments: [],
    };

    // Mark billed treatment plan items
    for (const li of created.items) {
      if (li.treatment_plan_item_id) {
        for (const plan of db.treatmentPlans ?? []) {
          const found = plan.items.find((pi) => pi.id === li.treatment_plan_item_id);
          if (found) found.billed_invoice_id = created.id;
        }
      }
    }

    db.invoices.unshift(created);
    patient.outstanding_balance = db.invoices
      .filter((i) => i.patient_id === patient.id && i.status !== "void")
      .reduce((sum, i) => sum + i.balance, 0);
    saveMockDb(db);

    return HttpResponse.json({ data: created }, { status: 201 });
  }),

  http.post("/api/v1/invoices/:id/void", async ({ params, request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "billing.void_refund")) {
      return forbidden("Only Admin or Accountant users can void an invoice.");
    }
    const body = (await request.json()) as { reason?: string };
    if (!body.reason?.trim()) {
      return HttpResponse.json({ message: "Enter a reason for voiding this invoice." }, { status: 422 });
    }
    const db = loadMockDb();
    const inv = db.invoices.find((i) => i.id === Number(params.id));
    if (!inv) return HttpResponse.json({ message: "Invoice not found." }, { status: 404 });

    inv.status = "void";
    inv.balance = 0;
    inv.void_reason = body.reason.trim();

    // Release billed plan items so they can be re-billed if needed
    for (const li of inv.items) {
      if (li.treatment_plan_item_id) {
        for (const plan of db.treatmentPlans ?? []) {
          const found = plan.items.find((pi) => pi.id === li.treatment_plan_item_id);
          if (found && found.billed_invoice_id === inv.id) found.billed_invoice_id = null;
        }
      }
    }

    const patient = db.patients.find((p) => p.id === inv.patient_id);
    if (patient) {
      patient.outstanding_balance = db.invoices
        .filter((i) => i.patient_id === patient.id && i.status !== "void")
        .reduce((sum, i) => sum + i.balance, 0);
    }
    saveMockDb(db);
    return HttpResponse.json({ data: inv });
  }),

  http.post("/api/v1/invoices/:id/payments", async ({ params, request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "billing.take_payment")) return forbidden();

    const db = loadMockDb();
    const inv = db.invoices.find((i) => i.id === Number(params.id));
    if (!inv) return HttpResponse.json({ message: "Invoice not found." }, { status: 404 });
    if (inv.status === "void") {
      return HttpResponse.json({ message: "Cannot record payment on a voided invoice." }, { status: 422 });
    }

    const body = (await request.json()) as {
      amount?: number;
      method?: PaymentMethod;
      reference?: string | null;
      paid_at?: string;
      notes?: string | null;
    };
    if (body.method === "insurance") {
      return HttpResponse.json(
        { message: "Insurer payments are recorded as insurer remittances." },
        { status: 422 }
      );
    }
    const amount = Math.round(body.amount ?? 0);
    if (amount <= 0) {
      return HttpResponse.json({ message: "Enter a payment amount greater than UGX 0." }, { status: 422 });
    }
    if (amount > inv.balance) {
      return HttpResponse.json(
        { message: `Payment cannot exceed the remaining balance of UGX ${inv.balance.toLocaleString("en-UG")}.` },
        { status: 422 }
      );
    }

    const allPayments = db.invoices.flatMap((i) => i.payments);
    const nextPayId = Math.max(814, ...allPayments.map((p) => p.id)) + 1;
    const payment = {
      id: nextPayId,
      receipt_number: `RCP-${String(nextPayId).padStart(6, "0")}`,
      invoice_id: inv.id,
      patient_id: inv.patient_id,
      amount,
      method: body.method ?? "cash",
      reference: body.reference?.trim() || null,
      paid_at: body.paid_at || new Date().toISOString(),
      received_by: user.id,
      received_by_name: user.name,
      notes: body.notes?.trim() || null,
    };

    inv.payments.push(payment);
    const totalPaid = inv.payments.reduce((sum, p) => sum + p.amount, 0);
    const math = calculateInvoiceTotals({
      items: inv.items,
      discountAmount: inv.discount_amount,
      insuranceAmount: inv.insurance_amount,
      amountPaid: totalPaid,
    });
    inv.amount_paid = math.amount_paid;
    inv.balance = math.balance;
    inv.status = math.status;

    const patient = db.patients.find((p) => p.id === inv.patient_id);
    if (patient) {
      patient.outstanding_balance = db.invoices
        .filter((i) => i.patient_id === patient.id && i.status !== "void")
        .reduce((sum, i) => sum + i.balance, 0);
    }
    saveMockDb(db);
    return HttpResponse.json({ data: { invoice: inv, payment } }, { status: 201 });
  }),

  http.post("/api/v1/payments/:id/reverse", async ({ params, request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "billing.void_refund")) {
      return forbidden("Only Admin or Accountant users can reverse payments.");
    }
    const body = (await request.json()) as { reason?: string };
    if (!body.reason?.trim()) {
      return HttpResponse.json({ message: "Enter a reason for the payment reversal." }, { status: 422 });
    }
    const db = loadMockDb();
    const targetPayId = Number(params.id);

    for (const inv of db.invoices) {
      const orig = inv.payments.find((p) => p.id === targetPayId && p.amount > 0);
      if (orig) {
        const allPayments = db.invoices.flatMap((i) => i.payments);
        const nextPayId = Math.max(814, ...allPayments.map((p) => p.id)) + 1;
        inv.payments.push({
          id: nextPayId,
          receipt_number: `REV-${String(nextPayId).padStart(6, "0")}`,
          invoice_id: inv.id,
          patient_id: inv.patient_id,
          amount: -orig.amount,
          method: orig.method,
          reference: `Reversal of ${orig.receipt_number}: ${body.reason.trim()}`,
          paid_at: new Date().toISOString(),
          received_by: user.id,
          received_by_name: user.name,
          notes: body.reason.trim(),
        });

        const totalPaid = inv.payments.reduce((sum, p) => sum + p.amount, 0);
        const math = calculateInvoiceTotals({
          items: inv.items,
          discountAmount: inv.discount_amount,
          insuranceAmount: inv.insurance_amount,
          amountPaid: totalPaid,
          isVoid: inv.status === "void",
        });
        inv.amount_paid = math.amount_paid;
        inv.balance = math.balance;
        inv.status = math.status;

        const patient = db.patients.find((p) => p.id === inv.patient_id);
        if (patient) {
          patient.outstanding_balance = db.invoices
            .filter((i) => i.patient_id === patient.id && i.status !== "void")
            .reduce((sum, i) => sum + i.balance, 0);
        }
        saveMockDb(db);
        return HttpResponse.json({ data: inv });
      }
    }
    return HttpResponse.json({ message: "Payment not found." }, { status: 404 });
  }),

  /* ------------------------------------------------------------------------ */
  /* Expenses & Financial Reports (Admin & Accountant only)                   */
  /* ------------------------------------------------------------------------ */
  http.get("/api/v1/expense-categories", () => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "expenses.manage")) return forbidden();
    const db = loadMockDb();
    return HttpResponse.json({ data: db.expenseCategories ?? [] });
  }),

  http.post("/api/v1/expense-categories", async ({ request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "expenses.manage")) return forbidden();
    const body = (await request.json()) as { name?: string };
    if (!body.name?.trim()) {
      return HttpResponse.json({ message: "Category name is required." }, { status: 422 });
    }
    const db = loadMockDb();
    db.expenseCategories = db.expenseCategories ?? [];
    const nextId = Math.max(0, ...db.expenseCategories.map((c) => c.id)) + 1;
    const created = { id: nextId, name: body.name.trim() };
    db.expenseCategories.push(created);
    saveMockDb(db);
    return HttpResponse.json({ data: created }, { status: 201 });
  }),

  http.get("/api/v1/expenses", ({ request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "expenses.manage")) return forbidden();
    const url = new URL(request.url);
    const from = url.searchParams.get("from");
    const to = url.searchParams.get("to");
    const catId = url.searchParams.get("expense_category_id");
    const db = loadMockDb();
    let list = [...(db.expenses ?? [])];
    if (from) list = list.filter((e) => e.expense_date >= from);
    if (to) list = list.filter((e) => e.expense_date <= to);
    if (catId && catId !== "all") {
      list = list.filter((e) => e.expense_category_id === Number(catId));
    }
    list.sort((a, b) => b.expense_date.localeCompare(a.expense_date));
    return HttpResponse.json({ data: list });
  }),

  http.post("/api/v1/expenses", async ({ request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "expenses.manage")) return forbidden();
    const body = (await request.json()) as {
      expense_category_id?: number;
      description?: string;
      amount?: number;
      expense_date?: string;
      payment_method?: PaymentMethod;
      reference?: string | null;
    };
    const db = loadMockDb();
    const cat = (db.expenseCategories ?? []).find((c) => c.id === Number(body.expense_category_id));
    if (!cat || !body.description?.trim() || !body.amount || body.amount <= 0) {
      return HttpResponse.json(
        { message: "Select a category, enter a description, and provide an amount above UGX 0." },
        { status: 422 }
      );
    }
    db.expenses = db.expenses ?? [];
    const nextId = Math.max(0, ...db.expenses.map((e) => e.id)) + 1;
    const created = {
      id: nextId,
      expense_category_id: cat.id,
      category_name: cat.name,
      description: body.description.trim(),
      amount: Math.round(body.amount),
      expense_date: body.expense_date || "2026-12-08",
      payment_method: body.payment_method ?? "cash",
      reference: body.reference?.trim() || null,
      recorded_by: user.id,
      recorded_by_name: user.name,
    };
    db.expenses.unshift(created);
    saveMockDb(db);
    return HttpResponse.json({ data: created }, { status: 201 });
  }),

  http.delete("/api/v1/expenses/:id", ({ params }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "expenses.manage")) return forbidden();
    const db = loadMockDb();
    db.expenses = (db.expenses ?? []).filter((e) => e.id !== Number(params.id));
    saveMockDb(db);
    return new HttpResponse(null, { status: 204 });
  }),

  http.get("/api/v1/reports/profit-loss", ({ request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "reports.view")) return forbidden();
    const url = new URL(request.url);
    const from = url.searchParams.get("from") ?? "2026-11-01";
    const to = url.searchParams.get("to") ?? "2026-12-31";
    const db = loadMockDb();
    const summary = computeFinancialReports(db.invoices ?? [], db.expenses ?? [], from, to);
    return HttpResponse.json({ data: summary });
  }),

  /* ------------------------------------------------------------------------ */
  /* SMS, Audit Logs & Settings                                               */
  /* ------------------------------------------------------------------------ */
  http.get("/api/v1/sms/templates", () => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "sms.view_logs")) return forbidden();
    const db = loadMockDb();
    return HttpResponse.json({ data: db.smsTemplates ?? [] });
  }),

  http.put("/api/v1/sms/templates/:id", async ({ params, request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "sms.manage_templates")) return forbidden();
    const body = (await request.json()) as { name?: string; body?: string; is_active?: boolean };
    const db = loadMockDb();
    const tpl = (db.smsTemplates ?? []).find((t) => t.id === Number(params.id));
    if (!tpl) return HttpResponse.json({ message: "Template not found." }, { status: 404 });
    if (body.name) tpl.name = body.name.trim();
    if (body.body) tpl.body = body.body.trim();
    if (body.is_active !== undefined) tpl.is_active = body.is_active;
    saveMockDb(db);
    return HttpResponse.json({ data: tpl });
  }),

  http.get("/api/v1/sms/messages", ({ request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "sms.view_logs")) return forbidden();
    const url = new URL(request.url);
    const patientId = url.searchParams.get("patient_id");
    const status = url.searchParams.get("status");
    const search = (url.searchParams.get("search") ?? "").trim().toLowerCase();
    const db = loadMockDb();
    let list = [...(db.smsMessages ?? [])];
    if (patientId) list = list.filter((m) => m.patient_id === Number(patientId));
    if (status && status !== "all") list = list.filter((m) => m.status === status);
    if (search) {
      list = list.filter(
        (m) =>
          (m.patient_name ?? "").toLowerCase().includes(search) ||
          m.phone.toLowerCase().includes(search) ||
          m.body.toLowerCase().includes(search)
      );
    }
    list.sort((a, b) => (b.sent_at ?? "").localeCompare(a.sent_at ?? ""));
    return HttpResponse.json({ data: list });
  }),

  http.post("/api/v1/sms/messages", async ({ request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "sms.send")) return forbidden();
    const body = (await request.json()) as {
      patient_id?: number | null;
      phone?: string;
      body?: string;
    };
    const db = loadMockDb();
    const patient = body.patient_id
      ? db.patients.find((p) => p.id === Number(body.patient_id))
      : null;

    if (patient?.sms_opt_out) {
      return HttpResponse.json(
        { message: `${patient.full_name} has opted out of SMS messages.` },
        { status: 422 }
      );
    }
    if (!body.phone?.trim() || !body.body?.trim()) {
      return HttpResponse.json({ message: "Phone number and message body are required." }, { status: 422 });
    }

    db.smsMessages = db.smsMessages ?? [];
    const nextId = Math.max(900, ...db.smsMessages.map((m) => m.id)) + 1;
    const created = {
      id: nextId,
      patient_id: patient?.id ?? null,
      patient_name: patient?.full_name ?? null,
      phone: formatPhoneUG(body.phone.trim()),
      body: body.body.trim(),
      event_type: "manual",
      status: "delivered" as const,
      error: null,
      sent_at: new Date().toISOString(),
      created_by_name: user.name,
    };
    db.smsMessages.unshift(created);
    saveMockDb(db);
    return HttpResponse.json({ data: created }, { status: 201 });
  }),

  http.post("/api/v1/sms/messages/:id/resend", ({ params }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "sms.send")) return forbidden();
    const db = loadMockDb();
    const msg = (db.smsMessages ?? []).find((m) => m.id === Number(params.id));
    if (!msg) return HttpResponse.json({ message: "SMS message not found." }, { status: 404 });
    msg.status = "delivered";
    msg.error = null;
    msg.sent_at = new Date().toISOString();
    saveMockDb(db);
    return HttpResponse.json({ data: msg });
  }),

  http.get("/api/v1/sms/automations", () => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "sms.manage_templates")) return forbidden();
    const db = loadMockDb();
    return HttpResponse.json({ data: db.smsAutomations });
  }),

  http.put("/api/v1/sms/automations", async ({ request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "sms.manage_templates")) return forbidden();
    const body = (await request.json()) as typeof loadMockDb extends () => infer D
      ? D extends { smsAutomations: infer A }
        ? A
        : never
      : never;
    const db = loadMockDb();
    db.smsAutomations = { ...db.smsAutomations, ...body };
    saveMockDb(db);
    return HttpResponse.json({ data: db.smsAutomations });
  }),

  http.patch("/api/v1/patients/:id/sms-opt-out", async ({ params, request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    const body = (await request.json()) as { sms_opt_out?: boolean };
    const db = loadMockDb();
    const patient = db.patients.find((p) => p.id === Number(params.id));
    if (!patient) return HttpResponse.json({ message: "Patient not found." }, { status: 404 });
    patient.sms_opt_out = Boolean(body.sms_opt_out);
    saveMockDb(db);
    return HttpResponse.json({ data: { sms_opt_out: patient.sms_opt_out } });
  }),

  http.get("/api/v1/audit-logs", ({ request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    const canAll = can(user.role, "audit.view_all");
    const canFinancial = can(user.role, "audit.view_financial");
    if (!canAll && !canFinancial) return forbidden();

    const url = new URL(request.url);
    const action = url.searchParams.get("action");
    const type = url.searchParams.get("auditable_type");
    const search = (url.searchParams.get("search") ?? "").trim().toLowerCase();

    const db = loadMockDb();
    let list = [...(db.auditLogs ?? [])];
    if (!canAll) {
      list = list.filter((e) => e.is_financial);
    }
    if (action && action !== "all") list = list.filter((e) => e.action === action);
    if (type && type !== "all") list = list.filter((e) => e.auditable_type === type);
    if (search) {
      list = list.filter(
        (e) =>
          e.user_name.toLowerCase().includes(search) ||
          e.auditable_type.toLowerCase().includes(search)
      );
    }
    list.sort((a, b) => b.created_at.localeCompare(a.created_at));
    return HttpResponse.json({ data: list });
  }),

  http.get("/api/v1/settings", () => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    const db = loadMockDb();
    return HttpResponse.json({ data: db.settings });
  }),

  http.put("/api/v1/settings", async ({ request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "settings.manage")) return forbidden();
    const body = (await request.json()) as Partial<ReturnType<typeof loadMockDb>["settings"]>;
    if (body.patient_adult_age !== undefined) {
      const age = Number(body.patient_adult_age);
      if (!Number.isInteger(age) || age < 16 || age > 21) {
        return HttpResponse.json(
          { message: "Patient adult age must be a whole number between 16 and 21." },
          { status: 422 }
        );
      }
    }
    const db = loadMockDb();
    db.settings = { ...db.settings, ...body };
    saveMockDb(db);
    return HttpResponse.json({ data: db.settings });
  }),

  http.post("/api/v1/mock/reset", () => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "settings.manage")) return forbidden();
    resetMockDb();
    return HttpResponse.json({ message: "Demo data reset to initial Ugandan seed." });
  }),
];
