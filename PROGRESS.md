# Trust Dental — Build Progress

## Current Phase
**Website Phase W5 (`web-w5-connect`) — public site connected and verified locally. Verpex deployment awaits production access and settings.**

- Replaced the website mocks with direct Laravel availability and submission requests. Home, Privacy notice, booking, metadata and generated images read the cached Laravel content.
- Verified public requests using Cloudflare's test widget, staff confirmation and the resulting calendar appointments against a separate MariaDB preview schema. The 13:30 booking appeared in both Week and Day views. A staff content edit appeared on the public page after revalidation.
- Verified that a production build renders with Laravel offline, that the authenticated hook can recover from a cold fallback, and that warm cached content survives an outage.
- Local Home Lighthouse scores were 91 mobile and 98 desktop for Performance, and 100 at both widths for Accessibility, Best Practices and SEO.
- Added the Verpex Node startup entry point and the deployment and local search runbook.

### Website Phase W4 (`web-w4-backend`)

- Added public content, availability, media and booking endpoints backed by MariaDB, with Turnstile verification, request limits, staff-only matching and scheduled retention.
- Connected the staff inbox and Website admin screens to Laravel by default. Confirming a request locks the dentist's schedule and creates the appointment, links the patient and audits the transition in one transaction.
- Website edits call the authenticated Next.js revalidation endpoint. The approved public pages still use their bundled content and booking preview until W5.
- Verified the full Laravel suite on the isolated MariaDB test schema, the staff TypeScript check and unit suite, and both production builds. The running Next.js build rejected an unauthenticated revalidation request and accepted the configured secret.

### Website Phase W3 (`web-w3-staff`)

- Added the mock booking inbox, filters and counts, patient matching, confirmation with conflict recheck, alternative proposals, decline, spam and status audit history. A confirmed request creates a mock appointment and links or creates the patient.
- Added admin editing for clinic details, hours and closures, hero, services, dentists, insurance, FAQs, media, versioned privacy and consent, and search metadata. Saves update the public mock payload and record audit history.
- Browser checks passed for role access, existing and new patient confirmation, calendar navigation, conflicts, all Website screens, FAQ ordering, image optimization and public payload changes. Captured the inbox and dentist editor at desktop width, with an inbox check at tablet and phone widths.
- The staff demo runs at `http://localhost:5173` and the existing Laravel API runs at `http://127.0.0.1:8000` using XAMPP MariaDB on port 3307. Applied two already-existing local migrations for patient district and user invite tokens.

### Website Phase W2 (`web-w2-booking`)

- Added service preselection, optional dentist and insurance, Kampala dates, a live availability grid, contact fields, versioned consent and Turnstile test verification. The noindex receipt shows only the generated reference and clinic contact details.
- Added development-only availability and booking mocks and documented the public API draft. The production build keeps call-to-book until the real API is connected.
- The emulated 390px phone flow completed in 9 seconds using the hosted Turnstile test widget. Chrome checks covered keyboard interactions, the accessibility tree, recoverable errors, receipt privacy, and 320px, 768px and 1440px layouts.
- API checks passed for closed days, dentist filters, stale slots and consent, invalid input and verification, the honeypot, early submissions, and the IP and phone limits. Production build and TypeScript passed, and production returned 404 for both mock endpoints.

### Website Phase W1 (`web-w1-site`)

- Built the standalone Next.js public app with a typed local seed payload. Home includes all planned sections, responsive navigation, an accessible insurance marquee, clinic-local hours and missing-content fallbacks. Added Privacy notice, a custom 404 and a call-to-book page.
- Generated per-page metadata, clinic and FAQ structured data, sitemap, robots, favicon and social share image. The [website README](website/README.md) has review commands, visual differences and the local search checklist.
- Production build, TypeScript, and Chrome review at 1440px, 768px, 390px and 320px passed. Browser checks covered keyboard navigation, the FAQ, route and metadata behavior, and missing data. A six-provider fixture verified hover, focus, touch pause, explicit resume, duplicate accessibility and reduced motion.
- Lighthouse on the production Home page met the W1 targets. Mobile scored 92 Performance, 100 Accessibility, 100 Best Practices and 100 SEO. Desktop scored 93, 100, 100 and 100 in those categories.

### Website Phase W0 (`web-w0-design`)

- Reviewed all 13 Stitch exports. Recorded public layout measurements, component rules and mobile behavior in [DESIGN.md](docs/design/DESIGN.md), the ordered page and content map in [SECTIONS.md](docs/design/website/SECTIONS.md), and sourcing and provenance rules in [IMAGE_SOURCES.md](docs/design/IMAGE_SOURCES.md).
- The owner authorized W1 implementation from the W0 specification. Final clinic branding, imagery, contact details and copy remain owner inputs.

**Main plan Phases 0–17:** recorded as complete and ready for release (`v1.0`).

### Phase 17 (`phase-17-handover`)
- **Handover Documentation:** Created [docs/user-guides.md](docs/user-guides.md) (Receptionist, Dentist, Accountant, Admin guides) and [docs/admin-maintenance-and-rollback.md](docs/admin-maintenance-and-rollback.md) (maintenance, live Uganda SMS provider swap, rollback plan).
- **Full Verification:** Verified complete Laravel PHPUnit test suite against MariaDB `trust_dental_test` and complete React frontend `typecheck`, `test`, and production `build`.

### Phase 16 (`phase-16-sms`)
- **SMS Engine & Provider Architecture:** Added `sms_templates` and `sms_messages` tables, `SmsProvider` contract + `FakeSmsProvider` (swappable for Africa's Talking / EgoSMS in production), and `SmsService` with Uganda `+256` phone normalization, template rendering, patient opt-out enforcement, `dedupe_key` duplicate prevention, and quiet hours (`21:00–07:00 EAT`) queueing.
- **SMS API & Scheduled Automations:** Implemented `SmsController` (templates CRUD, message log, manual send, failed resend, automation toggles, per-patient opt-out toggle) and `clinic:send-sms-reminders` scheduled hourly in `routes/console.php`.
- **Full Live API Switch:** Cleared `VITE_MOCKED_MODULES=` in `frontend/.env.example` (100% of modules now backed by Laravel + MariaDB) and added `SmsEngineTest.php`.

### Phase 15 (`phase-15-staging`)
- **Production Seeder:** Added `ProductionSeeder.php` (seeds only the initial Admin user via env vars + base Kampala clinic settings, services, insurance providers, and expense categories — zero fake demo patients).
- **Verpex Shared Hosting Guide:** Created [docs/deployment-verpex.md](docs/deployment-verpex.md) covering React SPA build, Laravel outside `public_html`, `.htaccess` SPA + API rewrite, single cPanel cron for scheduler + database queue (`queue:work --stop-when-empty`) + nightly backups, production `.env` checklist, and update steps.
- **Shared-Hosting Queue Schedule:** Registered `queue:work --stop-when-empty --max-time=50` in `backend/routes/console.php`.

### Phase 14 (`phase-14-hardening-backups`)
- **Role-specific Dashboards API:** Added `DashboardController` (`/dashboards/admin`, `/dashboards/dentist`, `/dashboards/receptionist`, `/dashboards/accountant`) with strict role isolation (`403` on cross-role access) and zero clinical data on Accountant's dashboard.
- **Security Hardening:** Added Laravel `encrypted` cast on `Patient.national_id` (AES-256-CBC at rest in MariaDB) and global `SecurityHeadersMiddleware` (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, HSTS over HTTPS).
- **Automated Backups:** Implemented `php artisan clinic:backup --keep=14` (MariaDB dump + private patient files ZIP archive + retention pruning + `AuditLog` entry), scheduled daily at `02:00 EAT` in `backend/routes/console.php`, and documented restore steps in [docs/backup-and-restore.md](docs/backup-and-restore.md).
- **Frontend switch & Tests:** Removed `dashboards` from `VITE_MOCKED_MODULES` in `frontend/.env.example` (only `sms` remains) and added `DashboardsAndHardeningTest.php`.

### Phase 13 (`phase-13-billing`)
- **Migrations & Models (Whole-shilling integer money):** Added `services`, `insurance_providers`, `patient_insurances`, `invoices`, `invoice_items`, `payments`, `expense_categories`, and `expenses` tables + `Auditable` financial models (`$isFinancialAudit = true`).
- **Transactional Invoice & Payment Engine (`InvoiceService`):** Safe `INV-`/`RCP-`/`REV-` numbering, whole-shilling integer calculations inside `DB::transaction`, `409 Conflict` double-billing protection on treatment plan items, `discount_approval_limit` enforcement, overpayment rejection, payment reversals (negative offset entries; payments never deleted), and invoice voiding releasing plan items.
- **Server-Side PDFs (`barryvdh/laravel-dompdf`):** Implemented A4 PDF invoice (`/invoices/{id}/pdf`) and A4 + 80mm narrow receipt PDFs (`/payments/{id}/receipt-pdf?format=a4|narrow`).
- **Expenses & Financial Reports:** Implemented `ExpenseController` and `ReportController` (`/reports/profit-loss`, `/revenue`, `/income-by-method`, `/income-by-service`, `/outstanding-balances`, `/expenses-by-category`, `/daily-cash-summary`), restricted to Admin & Accountant (`403` for Dentist/Receptionist).
- **Seeders & Frontend switch:** Added `BillingSeeder` (Ugandan dental services, UAP/Jubilee/AAR insurance providers, expense categories) and removed `billing,expenses,reports` from `VITE_MOCKED_MODULES` in `frontend/.env.example`.
- **Tests:** Added `BillingAndReportsTest.php` verifying invoice math, double-billing `409`, discount limits, PDFs, reversals, voids, and exact P&L/daily cash totals on MariaDB.

### Phase 12 (`phase-12-clinical`)
- **Migrations & Models:** Added `visits`, `treatment_plans`, `treatment_plan_items`, and `patient_files` tables + `Auditable` models (`Visit`, `TreatmentPlan`, `TreatmentPlanItem`, `PatientFile`).
- **Clinical API & Policies:** Implemented `VisitController`, `TreatmentPlanController` (completing an item attaches `visit_id`, marks billable, and syncs plan status), and `PatientFileController` (private `local` disk storage with randomized UUID filenames, MIME sniffing, 10 MB limit, Receptionist restricted to `document|consent|other`, authenticated download streaming with `AuditLog` entry).
- **Privacy Enforcement:** Accountant receives `403 Forbidden` on all visits, treatment plans, and files endpoints.
- **Seeders & Frontend switch:** Added `ClinicalSeeder` and removed `clinical` from `VITE_MOCKED_MODULES` in `frontend/.env.example`.
- **Tests:** Added `ClinicalRecordsTest.php` verifying visits, treatment plan completion, role upload limits, private file auth, and download auditing on MariaDB.

### Phase 11 (`phase-11-patients-appointments`)
- **Migrations & Concurrency-safe Numbering:** Added `sequences`, `patients`, `emergency_contacts`, `medical_histories`, `dental_histories`, and `appointments` tables on MariaDB plus `SequenceService` (`TD-000xxx` using `lockForUpdate()`).
- **Patients & Histories API:** Implemented `PatientController`, `PatientPolicy`, `PatientResource` / `PatientDetailResource` (strictly omitting allergies and clinical histories for Accountant), live duplicate check (`/patients/check-duplicate`), emergency contacts CRUD, and audited medical/dental history upserts (`403` for Accountant).
- **Appointments API:** Implemented `AppointmentController`, `AppointmentPolicy`, and `AppointmentService` with dentist overlap rejection (`409 Conflict` + `next_free_slot` skipping clinic lunch `12:30–13:30`), status workflow, and Dentist own-appointment-only edit enforcement.
- **Seeders & Frontend switch:** Added `PatientSeeder` and `AppointmentSeeder`, and removed `patients,appointments` from `VITE_MOCKED_MODULES` in `frontend/.env.example`.
- **Tests:** Added `PatientsAndAppointmentsTest.php` — all backend tests passing against MariaDB `trust_dental_test`.

### Phase 10 (`phase-10-auth`)
- **Laravel 12 + MariaDB setup:** Created `backend/` with Laravel 12.75.0 and Laravel Sanctum 4.5.0 configured against local MariaDB (`trust_dental` and `trust_dental_test`, no SQLite), CORS with `supports_credentials = true`, stateful API middleware, and consistent JSON error envelopes under `/api/v1`.
- **Migrations & Seeders:** Added clinic columns to `users` (`phone`, `role`, `is_active`, `last_login_at`, soft deletes), created `audit_logs` and `settings` tables, and seeded the four Ugandan demo staff accounts plus default Kampala clinic settings.
- **Auth, Users, Settings & Audit Log API:** Implemented `AuthController` (login with 5-attempt `429` lockout, deactivated `403`, audit logging, logout, `/auth/me`, password change/forgot/reset), `UserController` (Admin CRUD, deactivate/activate with self-deactivation guard, password reset, `/users/dentists`), `SettingController` (Admin update, audited), and `AuditLogController` (Admin full view, Accountant financial-only view, Dentist/Receptionist `403`).
- **Auditable trait & Policies:** Added `Auditable` model trait (recording `created`/`updated`/`deleted` changes excluding password/tokens) and `UserPolicy`, `SettingPolicy`, `AuditLogPolicy`.
- **Frontend integration:** Updated `frontend/src/api/client.ts` to auto-fetch `/sanctum/csrf-cookie` before mutating requests for non-mocked modules, and removed `auth,users,audit,settings` from `frontend/.env.example` `VITE_MOCKED_MODULES`.
- **Tests:** Added `backend/tests/Feature/AuthAndUsersTest.php` — 9/9 tests (59 assertions) passing against MariaDB `trust_dental_test`.

### Phase 9 (`phase-09-polish`)
- Reconciled [docs/api-contract.md](docs/api-contract.md) with all implemented frontend modules and marked it **Version 1.0 (Frozen)**.
- Created [docs/usability-walkthrough.md](docs/usability-walkthrough.md) covering end-to-end daily workflows for Receptionist, Dentist, Accountant, and Admin.
- Verified full TypeScript check (`npm run typecheck`), full Vitest suite (8 files, 32/32 tests passing), production build (`npm run build`), and browser screenshots at `1440px` and tablet (`820px`) with 0 console errors.

### Phase 8 (`phase-08-dashboards`)
- **Role-specific Dashboards (`/`):** Built `DashboardPage` using the three approved patterns (4 white bordered stat cards, Quick actions grid, Upcoming appointments panel grouped by Today/Tomorrow) plus role-specific tables for Admin, Dentist, Receptionist (with one-click `Check in` matching `docs/design/screens/receptionist_dashboard/code.html`), and Accountant (open invoices & financial metrics only, zero clinical data).

### Phase 7 (`phase-07-sms-settings`)
- **SMS (`/sms` + Patient `Messages` tab):** Delivery log with status badges & one-click `Resend` for failed messages, manual send modal (respecting patient opt-out), template editor with live placeholder preview (Admin), automation toggles (Admin), and per-patient SMS opt-out switch.
- **Settings & Audit Log (`/settings`, Admin only):** Clinic details, working hours, default appointment length, discount approval limit, invoice footer, searchable Audit Log viewer (with Accountant financial-only scoping enforced in MSW), and mock-mode `Reset demo data`.

### Phase 6 (`phase-06-reports`)
- **Reports & Expenses (`/reports`, Admin & Accountant only):** Date-range filtered Profit & Loss summary (Total income, Total expenses, Net income, Outstanding balances), Income by payment method, Expenses by category, Billed revenue by service, Expenses CRUD table + modal, Daily cash summary, browser CSV export, and Print/PDF support.
- **Tests:** Added financial report aggregation unit tests (`report-utils.test.ts` — 32/32 Vitest tests passing).

### Phase 5 (`phase-05-billing`)
- **Billing hub (`/billing`):** Invoices list, Outstanding balances list, Clinic Services UGX price list, and Insurance providers directory.
- **Invoice detail (`/billing/invoices/:id`):** Matches `docs/design/screens/invoice_inv_000245/code.html` — line items, subtotal/discount/insurance/patient-total/paid/balance summary, payment history, Record Payment modal, Void Invoice (with reason), Reverse Payment (with reason; payments never deleted), and A4 Invoice + 80mm Receipt print views.
- **Create Invoice & Patient Billing tab:** Supports billing unbilled completed treatment plan items (blocks double-billing with `409 Conflict`), manual services, discounts with approval limit enforcement, insurance portions, and patient insurance policy management.
- **Tests:** Added integer money math unit tests (`billing-math.test.ts` — 30/30 Vitest tests passing).

### Phase 4 (`phase-04-clinical`)
- **Visits (`PatientVisitsTab`):** Reverse-chronological visit timeline, `Record visit` modal (linkable to a checked-in appointment or manual; complaint, diagnosis, treatment notes, teeth treated, follow-up date).
- **Treatment Plans (`PatientTreatmentPlansTab`):** Create plans, add procedures from the UGX service price list, track progress (`completed of total`), accept plans, complete items (attaching to visit and flagging as billable), and cancel items.
- **Files (`PatientFilesTab`):** Thumbnail grid for X-rays, photos, consent forms, and documents with 10 MB validation, image viewer modal, and role limits (Receptionist document/consent-only upload, Accountant blocked `403`).

## Completed

### Phase 0 (`phase-00-setup`)
- Repo setup, Vite + React + TypeScript + Tailwind + shadcn/ui theme from `DESIGN.md`, shared UI components, formatters, `can(role, action)` permission matrix, app shell, `docs/api-contract.md`, MSW Ugandan demo mocks, and `/styleguide` gate.

### Phase 1 (`phase-01-auth`)
- `/login`, `/forgot-password`, `/reset-password`, `ChangePasswordModal`, `SessionTimeoutWarning`, role-filtered route guards + `"You do not have access"`, Admin `/users` management module, and mock security rules (deactivated user `403`, 5-attempt lockout `429`).

### Phase 2 (`phase-02-patients`)
- Golden Screens `/patients` and `/patients/:id`, fast registration with live duplicate warning, emergency contacts CRUD, medical & dental history forms, Accountant clinical privacy boundary, and printable registration summary.

### Phase 3 (`phase-03-appointments`)
- **Appointments page (`/appointments`):** Four integrated views — **Week View** (Mon–Sat `08:00–16:00`, Today column highlight, lunch break row, status legend, dentist filter), **Day View** (per-dentist columns), **List View** (Today/Upcoming/All + dentist, status & search filters + one-click `Check in`), and **Dentist's Today's Queue** (ordered patient queue with one-click `Check in`, `Start visit`, `Complete`).
- **Booking, rescheduling & conflict detection:** `AppointmentFormModal` (patient picker, dentist select, date/time/duration) enforcing dentist overlap checks (`409 Conflict`) in MSW with clear conflict details and a one-click `Use suggested slot` action (skipping clinic lunch `12:30–13:30`).
- **Status workflow:** `AppointmentDetailModal` with one-click transitions (`Confirm`, `Check in`, `Start visit`, `Complete`, `No-show`, `Cancel` with confirmation dialog) obeying Admin/Receptionist vs Dentist own-appointment permissions.
- **Patient hub integration:** Added `Appointments` tab and pre-filled `Book appointment` modal to `/patients/:id`.
- **Tests:** Added unit tests for overlap detection, next-free-slot calculation, and appointment schemas (6 test files, 26/26 Vitest tests passing).

## Dentist Schedules, Shifts, Roster & Time Off (`feat-dentist-schedules`, 2026-12-16)
- **Branch:** `feat-dentist-schedules` (awaiting review/approval before merge).
- **Backend (Laravel 12 + MariaDB):**
  - Migration `2026_12_16_000100_create_dentist_schedule_tables.php`: added `shift_templates` (seeded `Morning 08:00–13:00`, `Afternoon 13:00–17:00`), `users.schedule_mode`, `dentist_shifts`, `roster_entries`, `dentist_time_off`, `appointments.override_reason` & `overridden_by`, `settings.allow_receptionist_override` (default `0`), and safe backfill of clinic hours for all existing dentists.
  - Added models (`ShiftTemplate`, `DentistShift`, `RosterEntry`, `DentistTimeOff`), `DentistScheduleSeeder` (demonstrating full-time weekly, part-time Mon/Wed/Fri weekly, roster mode, and upcoming leave), and automatic default weekly shifts for newly created dentists.
  - Built single `DentistAvailabilityService` (timezone `Africa/Kampala`) reused across `AppointmentController`, `BookingRequestController` (`confirm` & `propose`), `BookingAvailability` (public website availability & `"Any dentist"` union), `DashboardController`, and `DentistScheduleController`.
  - Added `ShiftTemplateController` and `DentistScheduleController` with role permissions (Admin full, Receptionist view + edit roster & time off, Dentist view own only, Accountant 403), override-with-reason + `schedule_override` audit logging, and non-destructive `affected_appointments` warnings.
- **Frontend (React + TypeScript):**
  - Added **Schedules** tab on the Appointments page (no new sidebar item) with Weekly pattern editor (multi-shift per day, Copy to other days, Weekly/Roster switch), Roster grid (week navigation, Off/Template/Full day/Custom shift, Copy last week), Time off list & form, and affected-appointments reschedule warning banner.
  - Shaded dentist working hours and greyed out time off on the Calendar week & day views.
  - Filtered the Booking form dentist dropdown to dentists on duty for the chosen date/time (with empty-state note + optional show-all toggle) and added inline pre-submit shift/time-off warnings with Admin/permitted override reason UI.
  - Added **Shift templates** editor and `allow_receptionist_override` toggle in Settings (Admin), and **Dentists on duty today** panel on Admin & Receptionist dashboards directly above Upcoming appointments.
- **Configurable Clinic Lunch Break (`feat-dentist-schedules`, 2026-12-16):**
  - Added migration `2026_12_16_000200_add_lunch_break_settings_and_shift_templates.php` seeding `lunch_break_enabled=1`, `lunch_break_start=13:00`, `lunch_break_end=14:00`, updating untouched `Afternoon` shift template to `14:00–17:00`, and adding `Full day 08:00–17:00`.
  - Moved the lunch break rule into `DentistAvailabilityService` (`during_lunch_break`, Africa/Kampala, no-op on days whose working hours don't include lunch such as Saturday ending at `13:00`) and removed all hard-coded `12:30–13:30` constants across `BookingAvailability`, `AppointmentService`, `DentistAvailabilityService`, and `frontend/src/`.
  - Added Admin Settings validation (`end > start` and within clinic working hours) + amber `affected_appointments` warning banner with Reschedule action (never auto-cancelling), dynamic grey `Lunch break` band on Week/Day calendar views, lunch exclusion in staff/public time pickers, inline lunch warning + Admin override in booking/reschedule forms, and `"Lunch break"` status on Admin/Receptionist Dashboard.
- **Verification:** Backend `php artisan test` **45 passed (518 assertions)** including 12 `DentistSchedulesTest` cases; Frontend `tsc -b --noEmit`, `vitest run` **41 passed**, and `vite build` all passed cleanly.

## Next
- Await review and approval of `feat-dentist-schedules` before merging/deploying.
