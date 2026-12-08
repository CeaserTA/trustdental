import { http, HttpResponse } from "msw";
import { can } from "@/lib/permissions";
import { loadMockDb, resetMockDb, saveMockDb, stripPassword } from "@/mocks/db";

function getAuthedUser() {
  const db = loadMockDb();
  if (!db.currentUserId) return null;
  return db.users.find((u) => u.id === db.currentUserId && u.is_active) ?? null;
}

function unauthenticated() {
  return HttpResponse.json({ message: "Unauthenticated." }, { status: 401 });
}

function forbidden(message = "You do not have permission to perform this action.") {
  return HttpResponse.json({ message }, { status: 403 });
}

export const handlers = [
  // Auth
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
    const user = db.users.find((u) => u.email.toLowerCase() === email);
    if (!user || user.password !== password) {
      return HttpResponse.json(
        {
          message: "The email address or password you entered is incorrect.",
          errors: { email: ["Invalid credentials."] },
        },
        { status: 422 }
      );
    }

    if (!user.is_active) {
      return HttpResponse.json(
        { message: "This account has been deactivated. Contact the clinic admin." },
        { status: 403 }
      );
    }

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

  // Patients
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

    // Accountant sees limited demographics and no clinical/allergy fields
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

  // Appointments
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

  // Settings & mock reset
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
