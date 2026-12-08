import { http, HttpResponse } from "msw";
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
    const balance = url.searchParams.get("balance") ?? "all";
    const page = Math.max(1, Number(url.searchParams.get("page") ?? 1));
    const perPage = Math.min(100, Math.max(1, Number(url.searchParams.get("per_page") ?? 20)));

    const db = loadMockDb();
    let list = [...db.patients];

    if (search) {
      list = list.filter(
        (p) =>
          p.full_name.toLowerCase().includes(search) ||
          p.patient_number.toLowerCase().includes(search) ||
          p.phone.toLowerCase().includes(search)
      );
    }

    if (balance === "outstanding") {
      list = list.filter((p) => p.outstanding_balance > 0);
    } else if (balance === "clear") {
      list = list.filter((p) => p.outstanding_balance === 0);
    }

    const sanitized = list.map((p) => {
      if (user.role === "accountant") {
        const { allergies: _allergies, notes: _notes, ...limited } = p;
        return limited;
      }
      return p;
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

  http.get("/api/v1/patients/:id", ({ params }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "patients.view")) return forbidden();

    const db = loadMockDb();
    const patient = db.patients.find((p) => p.id === Number(params.id));
    if (!patient) {
      return HttpResponse.json({ message: "Patient not found." }, { status: 404 });
    }

    if (user.role === "accountant") {
      const { allergies: _allergies, notes: _notes, ...limited } = patient;
      return HttpResponse.json({ data: limited });
    }

    return HttpResponse.json({ data: patient });
  }),

  /* ------------------------------------------------------------------------ */
  /* Appointments                                                             */
  /* ------------------------------------------------------------------------ */
  http.get("/api/v1/appointments", ({ request }) => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    if (!can(user.role, "appointments.view")) return forbidden();

    const url = new URL(request.url);
    const status = url.searchParams.get("status");
    const page = Math.max(1, Number(url.searchParams.get("page") ?? 1));
    const perPage = Math.min(100, Math.max(1, Number(url.searchParams.get("per_page") ?? 20)));

    const db = loadMockDb();
    let list = [...db.appointments];
    if (status && status !== "all") {
      list = list.filter((a) => a.status === status);
    }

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

  /* ------------------------------------------------------------------------ */
  /* Settings & mock reset                                                    */
  /* ------------------------------------------------------------------------ */
  http.get("/api/v1/settings", () => {
    const user = getAuthedUser();
    if (!user) return unauthenticated();
    const db = loadMockDb();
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
