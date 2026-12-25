# Trust Dental — Build Progress

## Current Phase
**Insurance Coverage Engine & Visit Forms (`feat-insurance-coverage`) — implemented and verified locally; branched from `feat-insurance-foundation` (do NOT merge into `main` yet).**

- Applied idempotent migration `2026_12_25_000300_add_insurance_coverage_and_visit_forms.php` on local `trust_dental` (`DB_PORT=3307`): added `invoice_items.{coverage_status, insurer_amount, patient_amount}` (backfilled `3/3` existing items to `not_applicable`, `0`, `line_total`), created `invoice_insurance` immutable snapshots (`0` rows), added `visits.{patient_insurance_id, insurance_card_seen_by, insurance_card_seen_at, consultation_cleared_note}`, created `insurance_visit_forms` (`IVF-xxxxxx`, `0` rows), and seeded `settings.insurance_declaration_text` + `insurance_declaration_version = 1`.
- Built single backend `CoverageCalculator` (whole-shilling integer UGX math; co-pay override over provider default; explicit service rule → category rule → provider defaults for consultation/medicines/services; discount capped strictly to patient share) and wired it into `ConsultationGateService`, `VisitBillingService`, and `InvoiceService` (with Admin/Accountant manual override requiring an audited reason, Receptionist self-pay switch-off requiring an audited reason, and `422` rejection of new `payments.method = 'insurance'` while preserving historical rows in reports).
- Implemented consultation insurance co-pay support (`card_seen` required, `0%` clears immediately, `>0%` holds in `awaiting_consultation_fee` until co-pay paid with `consultation_cleared_note = 'Insurance co-pay'`, `POST /visits/{visit}/consultation/remove-insurance` while unpaid, and `insurance_copay_count`/`insurance_copay_total` on Consultation Exceptions report).
- Built `InsuranceVisitFormService`, `InsuranceVisitFormController`, and A4 DomPDF template `resources/views/pdf/insurance-visit-form.blade.php` (sequential `IVF-xxxxxx`, live regeneration while `pending_signature`, SHA-256 totals hash mismatch `409`, guardian signature & Ugandan phone enforcement for minors under `patient_adult_age`, private content-sniffed 5 MB scan storage & audited download, Admin void & regenerate, `"SIGNED COPY"` reprint, `GET /insurance-forms?status=unsigned`, non-blocking visit completion, zero clinical/diagnosis notes, zero fingerprint/biometric fields).
- Updated Invoice PDF, Visit Statement PDF, and 80mm browser receipt view to show insurer, member/policy numbers, insurer share, and patient share; updated frontend `VisitBillingPage` (Insurance card + backend-driven per-line split table + InsuranceVisitFormCard), `VisitQueueTab` (card-seen & split preview in Insured dialog, `Co-pay UGX due`, `Remove insurance`, `Form unsigned` badge, Admin Needs attention unsigned forms), `CreateInvoiceModal`, `InvoiceDetailPage`, `BillingPage` (`Insurer share` column, `Insured only` filter, `Insurance > Unsigned forms` sub-tab), `ReportsPage`, `SettingsPage` (declaration editor + version badge), `RecordPaymentModal` (removed `Insurance` method), MSW mocks, and `docs/api-contract.md`.
- Verified **123/123** full Laravel PHPUnit tests (`1,967` assertions) on MariaDB `3307` `trust_dental_test` (including new `InsuranceCoverageAndFormTest` and extended `JourneyEndToEndTest` insured co-pay variant); frontend **87/87** Vitest tests (`17` files), `tsc -b --noEmit`, and `vite build` all passed; visually verified `visit-billing-insurance-card-1440.png` and `insurance-visit-form-sample.png`.

### Insurance Foundation (`feat-insurance-foundation`, pushed to `origin`, not merged to `main`)

- Applied idempotent migrations `2026_12_25_000100_add_insurance_foundation_schema.php` and `2026_12_25_000200_amend_insurance_foundation_and_add_adult_age.php` on local `trust_dental` (`DB_PORT=3307`): extended `insurance_providers` (`default_copay_percent`, `covers_medicines`, optional `claim_submission_method`, `claim_email`, `portal_url`, `payment_terms_days`, `claim_notes`), created `insurer_service_rules` (coverage `covered|excluded` + `notes`, with unique `(insurance_provider_id, service_id)` and `(insurance_provider_id, category)` indexes; dropped unused `requires_preauth` and `insurance_providers.requires_signed_form` per amendments), extended `patient_insurances` (holder relationship/principal/employer/scheme, `valid_from`/`valid_to`, `copay_percent_override`, `verification_status`/`verified_by`/`verified_at`/`verification_note`), added `invoices.insurance_provider_id` + `invoices.patient_insurance_id` with exact unique name backfill (`3` providers, `0` existing policies [`0` blank member numbers], `2` invoices [`0` with insurance provider names] on local `trust_dental`), and seeded Admin-editable `settings.patient_adult_age = 18` (`16–21`).
- Added `InsurerServiceRule` model, `RuleResolver` service (coverage-only `service` → `category` → `default` precedence; no pre-authorization), and single-source-of-truth `PatientInsurance::eligibility()` evaluated in `Africa/Kampala` (`ClinicTime`), plus read-only `Patient::insuranceSummary()` (`provider_name` + `verified` only, safe for Dentist) and `Patient::reportedOnlineInsurance()`.
- Enforced API rules in `ServiceAndInsuranceController`, `ConsultationGateService`, `InvoiceService`, `VisitBillingService`, `BookingRequestController`, `ReportController`, `SettingController`, and `PatientSummaryService`: required non-empty `member_number`, one active policy per patient/insurer (`409`), inactive providers rejected (`422`) and excluded from summary/filter/mix/dropdowns, `verify` (min 5-char note) & `reject-verification` endpoints, automatic verification reset on sensitive edits (audited), consultation clearance requiring eligible policy, `POST /visits/{visit}/consultation/revert-clearance` (Receptionist/Admin while `waiting_for_doctor`), website confirmation no longer auto-creating blank policies (kept as online-reported hint), Consultation Exceptions excluding voided/cancelled/left/reverted insurance clearances, manual invoice insurer requirement (`422`), cache invalidation (`PatientSummaryService` & `DashboardAnalyticsService`), selective `WebsiteContent::revalidate()` on public-site field edits only, and `patient_adult_age` (`16–21`, Admin-only). No fingerprint or biometric fields anywhere.
- Updated frontend with unified React Query key factory (`insuranceKeys`), full `ProviderFormModal` (Basic / Coverage / Claims sections without per-insurer signed-form switch) + coverage-only `ProviderRulesPanel` + Active switch & Edit actions in `BillingPage > Insurance providers`, full `PatientBillingTab` (real Active/Inactive, Verified/Unverified/Rejected, Expired, Not yet valid, Insurer inactive, Member number missing badges; Add/Edit/Verify/Reject/Deactivate dialogs; conditional principal/employer fields; online-reported hint banner), `patient_adult_age` input in `SettingsPage`, header `<InsuranceSummaryBadge>` + `"Add insurance"` link on `PatientDetailPage`, queue row badges + eligible/ineligible clearance dialog with `"Verify now"` + `"Revert clearance"` in `VisitQueueTab`, active-provider-only & required insurer validation in `CreateInvoiceModal`, updated MSW mocks, and updated `docs/api-contract.md`.
- Verified **118/118** full Laravel PHPUnit tests (`1,793` assertions) on MariaDB `3307` `trust_dental_test`; frontend **83/83** Vitest tests (`16` files), `tsc -b --noEmit`, and `vite build` all passed; visually verified 1440px screenshots of the Provider dialog and Patient Billing tab.

### Consultation Fee Gate (`feat-consultation-gate`, merged to `main`)

- Applied all 5 previously pending migrations on local `trust_dental` (`DB_PORT=3307`) after backing up to `backups/trust_dental_pre_consultation_gate_20261222_202619.sql` (`102,187` bytes), then applied `2026_12_23_000100_add_consultation_gate_schema.php` (backfilled `2` existing invoices as `'general'`, grandfathered `4` existing visits including `2` open `waiting_for_doctor` visits with `consultation_required = false` / `consultation_cleared_via = 'not_required'`, defaulted `3` existing insurance providers to `covers_consultation = true`, seeded `consultation_fee_required = '1'` and `consultation_service_id = 1` [`CONS-01`]).
- Extended `VisitStateMachine` with `awaiting_consultation_fee` (`system_only` clearance to `waiting_for_doctor`, reverse transition on consultation payment reversal, defence-in-depth start check returning `409` `"The consultation fee has not been cleared."`, and atomic consultation invoice void/review handling on `left_without_being_seen` and `undo-check-in`).
- Added `ConsultationGateService`, `WaiverRequest`, `WaiverRequested` event hook (ready for future SMS notifications), `WaiverRequestController`, and `InvoiceService` hooks/guards (atomic consultation invoice creation copying service price at check-in, full-payment auto-clearance, payment reversal rules, narrowly scoped `applyConsultationInsurance()`, `422` consultation discount rejection for all roles, `409` manual duplicate consultation invoice block, and same-day returning-patient credit without double charging).
- Updated `CloseUnseenVisitsCommand` to also close unseen `awaiting_consultation_fee` visits with the same invoice void/review rules; updated `TreatmentPlanController::completeItem()` to require an active `with_doctor` visit (auto-attaching `visit_id`, `409 "Start the visit first."` otherwise, Admin historical completion with required reason); added `GET /api/v1/reports/consultation-exceptions`, `GET /api/v1/visits/needing-review`, and `POST /api/v1/visits/{visit}/resolve-review`.
- Updated the frontend with shared `RecordPaymentModal` (with receipt actions), `VisitQueueTab` (`Awaiting fee` filter & amber badge, `UGX 50,000 due`, Receptionist/Admin `Take payment`/`Insured`/`Waive`/`Request emergency waiver`/overflow `More` menu, Dentist greyed awaiting-fee row with `Awaiting payment` and no Start button, Admin `Needs review` section, walk-in & check-in fee toast with `"Take payment now"` action), `PendingWaiverAlertBar` above `"Today's appointments"` on Admin dashboard (five stat cards and right column untouched), queue tab count badge, `Consultation exceptions` tab in `ReportsPage`, consultation settings + service price link in `SettingsPage`, `Covers consultation` toggle in `BillingPage` > Insurance providers, real visit status badges on `PatientDetailPage` Overview `"Recent visits"`, and updated `PatientTreatmentPlansTab`, MSW mocks, and `docs/api-contract.md`.
- Verified **98/98** full Laravel PHPUnit tests (`1,200` assertions) on MariaDB `3307` `trust_dental_test`; frontend **69/69** Vitest tests (`13` files), `tsc -b --noEmit`, and `vite build` all passed.

### Visit Spine (`feat-visit-spine`, committed as `82e02bf`)

- Added migration `2026_12_18_000200_add_visit_spine_columns.php` (`visits.status`, `source`, `previous_appointment_status`, `checked_in_at`, `started_at`, `sent_to_billing_at`, `completed_at`, `left_at`, `status_reason`, `checked_in_by`; nullable `chief_complaint`/`diagnosis`/`treatment_notes`; `appointments.is_walk_in`; idempotent backfill for existing visits, `checked_in`, and `in_progress` appointments) and `2026_12_18_000300_add_walk_in_cutoff_minutes_setting.php` (Admin setting `walk_in_cutoff_minutes`, default `0`, range `0–60`).
- Added `App\Services\VisitStateMachine` as the single transition authority for visits (`waiting_for_doctor` → `with_doctor` → `ready_for_billing` → `awaiting_payment` → `awaiting_medicine`/`completed`, plus `left_without_being_seen` and `cancelled`) and blocked direct `PATCH /appointments/{id}/status` edits to visit-owned statuses (`checked_in`, `in_progress`, `completed`).
- Added endpoints for check-in (`POST /appointments/{appointment}/check-in`), walk-in check-in (`POST /visits/walk-in`), live queue (`GET /visits/queue`), `start`, `send-to-billing`, `leave`, `undo-check-in`, and `reassign`, shared point-in-time on-duty logic (`DentistAvailabilityService::checkOnDutyAt()`) across walk-ins, live queue `on_duty_dentists`, and Dashboard "Dentists on duty today", plus scheduled end-of-day command `clinic:close-unseen-visits` (closes `waiting_for_doctor` 30 min after closing, logs warnings for `with_doctor` without closing).
- Restricted manual `POST /patients/{patient}/visits` to Admin backfill with a required reason (`409` for Dentist/Receptionist) and locked clinical edits outside `with_doctor` (Admin override requires `edit_reason` and writes `visit_clinical_admin_edit` audit entry).
- Replaced the inline Appointments queue tab with `VisitQueueTab` (status filter pills, live waiting timer, walk-in dialog with cutoff/lunch/closed banners and auto-selected on-duty dentist, reassign/leave/undo modals), added the "Walk-in cutoff (minutes)" field in `SettingsPage`, and updated `AppointmentDetailModal`, `DashboardPage`, `PatientDetailPage`, `PatientVisitsTab`, and `RecordVisitPage` (`/patients/:id/visits/:visitId`).
- Fixed TypeScript/UI/test issues (`src/mocks/db.ts`, `src/mocks/handlers.ts` queue date filtering, `src/lib/utils.ts` custom `font-size` `twMerge` group preserving `text-on-primary` on small primary buttons, `appointments-page.tsx`, `dashboard-page.tsx`, `visit-queue-tab.tsx`, `visit-spine.test.tsx`), added top-bar title matching for `/patients/:id/visits/:visitId` in `app-shell.tsx`, guarded against mismatched patient/visit IDs in `record-visit-page.tsx`, fixed `Appointment::visit()` to use `ofMany` excluding `cancelled` visits, eager-loaded `visit` on `AppointmentController::update()`, and returned `409` when checking in an appointment whose visit is `left_without_being_seen`.
- Verified **87/87** full Laravel PHPUnit tests (`1010` assertions) on MariaDB `3307` `trust_dental_test`; frontend **64/64** Vitest tests (`12` files), `tsc -b --noEmit`, and `vite build` all passed.
- Pending local DB note: `trust_dental` has 5 pending migrations (`2026_12_17_000100_clear_placeholder_dentist_photos`, `2026_12_17_000200_add_booking_past_grace_minutes_setting`, `2026_12_18_000100_add_invoice_due_days_setting`, `2026_12_18_000200_add_visit_spine_columns`, `2026_12_18_000300_add_walk_in_cutoff_minutes_setting`), left untouched pending approval (read-only counts: `2` existing visits [`1` appointment-linked, `1` walk-in], `2` `checked_in` appointments without a visit, `0` `in_progress`, `0` `completed` without a visit).

### Billing & Kampala Date Hotfixes (`hotfix-billing-dates`, committed as `2ccc34b`)

- Added `App\Support\ClinicTime` (`today()`, `rangeBoundsUtc()`) and `invoice_due_days` clinic setting (default 14, range 0–90, Admin editable).
- Removed hardcoded due date (`2026-12-22`) and discount limit (`50000`) from `CreateInvoiceModal`; added derived `visit_id` (from selected completed plan items) and `insurance_provider_name` (active `patient_insurances` select or free-text fallback).
- Switched all four role dashboards (`DashboardController`), `ReportController`, and `PatientDetailResource` from UTC `now()` to `Africa/Kampala` boundaries (Kampala wall time for `appointments.starts_at`, UTC bounds of Kampala day/week/month for `payments.paid_at`, `patients.created_at`, `invoices.issued_at`).
- Added 409 guards in `TreatmentPlanController` blocking cancellation of billed items and completion of cancelled items (with UI toast error display).
- Verified 21/21 Laravel PHPUnit tests (181 assertions) and 54/54 frontend Vitest tests + `tsc --noEmit`.

### Past-Booking & Opening-Hours Enforcement (`fix-past-bookings`)

- Enforced past-time (`in_the_past`, with Admin-configurable `booking_past_grace_minutes` defaulting to 15 min) and full-duration clinic opening-hours (`outside_opening_hours`, never overridable) centrally in `DentistAvailabilityService` in `Africa/Kampala` regardless of server UTC timezone.
- Added `X-Clinic-Now` response header (exposed via CORS) and `frontend/src/lib/clinic-clock.ts` so the frontend tracks authoritative server Kampala time even if the user's device clock is wrong.
- Updated staff booking/reschedule form, calendar Week/Day views (greyed past slots, click-to-create on future slots, Admin-only override on past slots), booking-request confirmation (asks for a new time if requested slot has passed), and Appointments List (**Past and still open** filter with count badge).
- Verified 36/36 Laravel PHPUnit tests (390 assertions, including 10 new `PastBookingValidationTest` cases with frozen time and UTC server TZ) and 52/52 frontend Vitest tests + `tsc --noEmit`.

### Website Phase W5 (`web-w5-connect`)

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
- **Merged into `main`:** Dentist shifts, roster mode, time off, availability rules, and configurable clinic lunch break (`13:00–14:00`).
- **Backend (Laravel 12 + MariaDB):**
  - Migration `2026_12_16_000100_create_dentist_schedule_tables.php`: added `shift_templates`, `users.schedule_mode`, `dentist_shifts`, `roster_entries`, `dentist_time_off`, `appointments.override_reason` & `overridden_by`, `settings.allow_receptionist_override` (default `0`), and safe backfill of clinic hours for all existing dentists.
  - Migration `2026_12_16_000200_add_lunch_break_settings_and_shift_templates.php`: seeded `lunch_break_enabled=1`, `lunch_break_start=13:00`, `lunch_break_end=14:00`, updated untouched `Afternoon` shift template to `14:00–17:00`, and added `Full day 08:00–17:00`.
  - Built single `DentistAvailabilityService` (timezone `Africa/Kampala`) reused across `AppointmentController`, `BookingRequestController` (`confirm` & `propose`), `BookingAvailability` (public website availability & `"Any dentist"` union), `DashboardController`, and `DentistScheduleController`.
- **Frontend (React + TypeScript):**
  - Added **Schedules** tab on Appointments (Weekly pattern, Roster grid, Time off, affected-appointments warning), calendar shift shading + dynamic grey `Lunch break` band, booking form dentist filtering + inline warnings & override, Settings shift templates + lunch break controls, and **Dentists on duty today** panel on Admin & Receptionist dashboards.

## Patient Summary, Breakdown & Data Quality (`feat-patients-summary`, 2026-12-16)
- **Merged into `main`:** Patient summary tiles, collapsed Breakdown panel, consistent list filters, role enforcement, Ugandan phone normalization, and read-only Admin data quality report.
- **Backend (Laravel 12 + MariaDB):**
  - Migration `2026_12_16_000300_add_registration_source_and_recall_months.php`: added `patients.registration_source` (`walk_in`, `website`, `other`, backfilled existing rows to `walk_in`) and `settings.recall_months = 6`.
  - Built `PatientSummaryService` computing all 5 summary tiles and 4 breakdowns via DB aggregates, cached 60s per role, using `Africa/Kampala` month boundaries and strict API-level role filtering.
  - Added consistent list filters on `GET /api/v1/patients` (`balance=gt0`, `recall=due`, `upcoming=none`, `insurance=insured|self_pay`, `registered=this_month`, `last_visit=30d|6m`), canonical `+256XXXXXXXXX` phone normalization, same-phone + similar-name duplicate detection, auto `registration_source = 'website'` on booking confirmation, and Admin-only `GET /api/v1/patients/data-quality` & `php artisan patients:data-quality`.
- **Frontend (React + TypeScript):**
  - Added clickable **Summary tiles**, active filter chip with **Clear** button, collapsed **Breakdown** panel with flat single-blue bars, Admin-only **Data quality report** panel on `/patients`, `registration_source` on patient forms, and `recall_months` in Settings.

## Patient Insights Charts & Compact Filters (`feat-patients-insights`, 2026-12-16)
- **Branch:** `feat-patients-insights` (branched from `main`, awaiting review/approval before merge).
- **Backend (Laravel 12 + MariaDB):**
  - Migration `2026_12_16_000400_add_created_at_index_to_patients_table.php`: added index on `patients.created_at`.
  - Added `PatientInsightsService` and `GET /api/v1/patients/insights` using DB aggregate queries with fixed Kampala `+03:00` `DATE_ADD` offset (no `CONVERT_TZ`), zero-filled weekly (Monday-start) and monthly periods, 60s per-role/param cache, `422` param validation, and `403` for Accountant.
  - Added `registered_from`, `registered_to`, `registration_source`, `age_group`, and `gender` filters to `GET /api/v1/patients` with exact chart-count parity. Kept `/patients/summary` insurance aggregation intact for Admin dashboard reuse.
- **Frontend (React + TypeScript + Recharts):**
  - Added chart color variables (`--chart-1..4`) in `frontend/src/index.css` and `frontend/src/components/ui/chart.tsx` wrapper.
  - Replaced the old Breakdown panel with **Patient insights** (`PatientInsights`, 4 Recharts cards in a 12-col responsive grid with takeaways, accessible hidden data tables, per-user `localStorage` persistence, and `"View list"` links), kept the 5 summary tiles strictly untouched, collapsed the Admin Data quality report into a slim **Data quality** bar (`DataQualityBar`), and compacted the Filters row to one desktop line with a **More filters** popover and removable chips.
- **Verification:** Backend `php artisan test` **54 passed (647 assertions)** including `PatientsInsightsTest` & `PatientsSummaryTest`; Frontend `tsc -b --noEmit`, `vitest run` **45 passed (9 files)**, `vite build`, and live Chrome screenshots at `1440px` and `820px` tablet width verified against `patients-insights.png`.

## Admin Dashboard Analytics (`feat-dashboard-analytics`, 2026-12-16)
- **Branch:** `feat-dashboard-analytics` (branched from `feat-patients-insights`, awaiting review/approval before merge).
- **Backend (Laravel 12 + MariaDB):**
  - Migration `2026_12_16_000500_add_dashboard_analytics_indexes.php`: safely added indexes on `payments.paid_at`, `expenses.expense_date`, `invoices.issued_at`, and `appointments(starts_at, status)`.
  - Added `DashboardAnalyticsService` and Admin-only `GET /api/v1/dashboard/analytics?range=this_month|last_month|3m|12m` (`403` for non-Admin, `422` for bad params, 60s cache per range, fixed `+03:00` Kampala SQL offset without `CONVERT_TZ`, reusing `PatientSummaryService::insuranceMix(4)` without duplicating the insurance query).
- **Frontend (React + TypeScript + Recharts):**
  - Added `AdminDashboardAnalytics` in the Admin dashboard left column directly below Today's appointments (leaving the 5 stat cards, right-column panels, sidebar, and top bar strictly untouched; added `whitespace-nowrap` to Today's appointments status pill and Check in button).
  - Four cards: `Revenue vs expenses` (last 6 months grouped columns, compact UGX axis, full UGX tooltips, red deficit takeaway), `Appointments by outcome` (stacked columns, Monday weeks / 12m months, 1-decimal no-show rate), `Revenue by service` (top 6 billed horizontal bars with proportional discount), and `Insurance mix` (donut with centered `N insured` + aligned counts), with info tooltips, per-user `localStorage` range persistence, accessible hidden data tables, skeletons, quiet empty/Retry states, and `prefers-reduced-motion`.
- **Verification:** Backend `DashboardAnalyticsTest` + `DashboardsAndHardeningTest` + `PatientsSummaryTest` **13 passed (137 assertions)**; Frontend `tsc -b --noEmit`, `vitest run` **49 passed (10 files)**, `vite build`, and live Chrome screenshots at `1440px` and `820px` verified against `admin-dashboard-analytics.png`.

## Doctor Workspace (`feat-doctor-workspace`, 2026-12-23)
- **Branch:** `feat-doctor-workspace` (branched from `feat-consultation-gate`, awaiting review/approval before merge).
- **Backend (Laravel 12 + MariaDB):**
  - Migration `2026_12_23_000200_add_doctor_workspace_tables.php`: extended `services` (`item_type`, `strength`, `unit`, `out_of_stock`; backfilled `CONS-01` -> `'consultation'`, 6 existing clinical services -> `'service'`), created `visit_services` (soft deletes, unique `treatment_plan_item_id`, `billed_invoice_id`), `prescriptions` (unique `visit_id`, `printed_at` UTC), and `prescription_items` (catalog or free-text, `supplied_by_clinic`, `billed_invoice_id`, plus handover placeholder columns `handed_over_at`/`handed_over_by`).
  - Updated `BillingSeeder` (idempotent `firstOrCreate`) to seed 10 dental medicines (`MED-01`..`MED-10`) without overwriting existing rows.
  - Added `App\Rules\FdiTooth`, `VisitService` (`isBilled()`), `Prescription`, `PrescriptionItem`, `DoctorWorkspaceService`, `DoctorWorkspaceController`, and A5 Blade template `resources/views/pdf/prescription.blade.php`.
  - Excluded non-service items (`medicine`, `consultation`) from public website payloads, availability, and website service publishing (`Service::saving` forces `show_on_website = false`).
  - Added `PATCH /api/v1/services/{service}/out-of-stock` (Admin, Accountant, Receptionist), `?item_type=` & `?for_workspace=1` filtering, diagnosis + empty-visit confirmation rules on `POST /api/v1/visits/{visit}/send-to-billing`, and idempotent `TreatmentPlanController` sync (`completeItem` / `cancelItem`).
- **Frontend (React + TypeScript):**
  - Rebuilt `/patients/:id/visits/:visitId` (`RecordVisitPage`) into the single-screen 7-section Doctor Workspace (patient banner with allergies & consultation badge, complaint & diagnosis, performed services + catalog/plan dialogs, treatment plan summary + plan-next-steps dialog, prescription table + catalog/free-text medicine dialog with out-of-stock & soft allergy confirmation + A5 Print prescription link, clinical notes/teeth/follow-up, sticky footer with live UGX totals & unsaved-changes guard, plus role/lock views for Dentist, Admin `Edit with reason`, Receptionist read-only, and Accountant denied).
  - Updated Billing **Services & medicines** price list tab with `All` / `Services` / `Medicines` filter, type/strength/unit fields, and `Out of stock` amber badge + quick toggle switch.
  - Updated Patient **Visits** tab to display performed services, prescription items, and a `Print Rx` button.
- **Verification:** Backend `php artisan test` **103 passed (1,316 assertions)**; Frontend `tsc -b --noEmit` (0 errors), `vitest run` **74 passed (14 files)**, `vite build` succeeded cleanly.

## Visit Billing, Payment, Handover & Front-Desk Queue (`feat-visit-billing`, 2026-12-23)
- **Branch:** `feat-visit-billing` (branched from `feat-doctor-workspace`, awaiting review/approval before merge).
- **Backend (Laravel 12 + MariaDB):**
  - Migration `2026_12_23_000300_add_visit_billing_and_handover_schema.php`: extended `visits` (`billing_issued_at`, `billing_issued_by`, `closed_with_balance`, `closed_with_balance_reason`, `medicine_released_early_by`, `medicine_released_early_reason`, `returned_to_doctor_count`) and `prescription_items` (`collection_status`, `not_collected_reason`, `not_collected_by`; backfilled existing rows to `'pending'`), and backfilled legacy partial-paid abandoned consultation invoices to `status = 'abandoned'`, `balance = 0` (`0` candidate rows on local `trust_dental`).
  - Added terminal invoice status `abandoned` (`"Closed: patient left"`) in `Invoice`, `VisitStateMachine`, `InvoiceService`, `InvoiceController` (`?invoice_type=` + `?status=abandoned`), `ReportController`, and `DashboardAnalyticsService`.
  - Grouped billed revenue by service as `Consultation`, `Medicines`, and individual clinical services in both Reports and Dashboard Analytics (excluding `void`, `draft`, and `abandoned` invoices) while keeping cash reports based on real payments.
  - Built `VisitBillingService`, `VisitBillingController`, and `resources/views/pdf/visit-statement.blade.php` (A4 & 80mm narrow, zero clinical data): bill preview & atomic/idempotent issue, return to doctor, payment auto-advancement & reversal guards, void-and-reissue line release, manual invoice guard (`409 "Bill this through the visit."`), clinic medicine handover / not-collected / Admin early release, Admin close-with-balance, and Admin Needs Attention aggregation.
  - Added `VisitBillingAndHandoverTest` (4 tests) and `JourneyEndToEndTest` (2 full frozen-time end-to-end tests covering booked, walk-in, insured, waiver, paid/partial leave, return-to-doctor, void/reissue, and close-with-balance with full report reconciliation).
- **Frontend (React + TypeScript):**
  - Built dedicated `/visits/:visitId/billing` page (`VisitBillingPage`) for Receptionist & Admin (`403` / Access Denied for Accountant & Dentist) with combined Visit bill panel, Adjustments card with live discount limit validation, Return to doctor / Issue bill / Issue and take payment actions, payment history & shared `RecordPaymentModal`, clinic medicines handover (`Hand over all`, per-line `Hand over`, `Not collected`), and Admin `Release medicines early` & `Close with balance` modals.
  - Updated **Appointments → Today's queue** (`VisitQueueTab`) with `Ready for billing`, `Awaiting payment`, `Collect medicine`, and `Completed` pills/counts, per-status Receptionist/Admin row actions (`Review bill`, `Take payment`, `Print statement`, `Hand over medicine`, `Print receipt`), Dentist read-only post-billing statuses, and Admin **Needs attention** section (stale >24h open visits, paid-but-left review, closed-with-balance).
  - Updated `BillingPage`, `InvoiceDetailPage` (type column/badges/filter, visit links hidden from Accountant, `Closed: patient left` status), and Today's appointments table on `DashboardPage` (leaving all five stat cards untouched).
  - Wrote [docs/reports/patient-journey-current.md](file:///C:/Users/SONY/Desktop/Trustdental/docs/reports/patient-journey-current.md) with Mermaid flowchart, visit state diagram, gates table, and Receptionist/Dentist click counts.
- **Verification:** Backend `php artisan test` **109 passed (1,595 assertions)**; Frontend `tsc -b --noEmit` (0 errors), `vitest run` **80 passed (15 files)**, `vite build` succeeded cleanly.

## Next
- Monitor GitHub Actions deployment to Verpex (`app.trustdental.dsmpride.com` and `trustdental.dsmpride.com`) after pushing `main`.
