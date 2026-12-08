# Trust Dental Record System: Implementation Plan

*Build plan for the AI development agent. Version 1, 8 December 2026.*

## 1. How to use this document

This is the single source of truth for building the Dental Record System for Trust Dental. The agent builds it one phase at a time. At the end of each phase it stops, summarizes what it did, and waits for the owner to review the code before starting the next phase.

**Agent working rules**

1. Work on one phase at a time, in order. Do not start the next phase until the owner says so.
2. Work in a git branch per phase (`phase-01-auth`, `phase-02-patients`, and so on). Commit in small, clear steps. Never push or merge without being asked.
3. Keep two files in the repo root and update them every phase: `PROGRESS.md` (what is done, what is next) and `DECISIONS.md` (any choice that deviates from this plan, with a reason).
4. Do not add libraries beyond those listed in section 3 without asking. Fewer dependencies is a goal.
5. Never commit secrets. All keys live in `.env`. Provide `.env.example` with every variable documented.
6. Write tests for the rules that matter (permissions, appointment conflicts, invoice and payment math, audit logging). See section 9.
7. Do not copy code from any other dental system or open-source reference. This is an original build.
8. If a requirement is unclear, make the simplest reasonable choice, record it in `DECISIONS.md`, and flag it in the end-of-phase summary.
9. Every phase ends with the phase's acceptance checklist, run and reported honestly. Report anything that does not pass.

**Design rules for the agent.** Before building any screen, read everything in `docs/design/`. Never invent colors, radii, spacing or fonts outside `DESIGN.md`, and obey the ban list in section 4. After building a screen, open it in the browser at 1440px and at tablet width, take screenshots, compare them with the matching reference in `docs/design/screens/`, and list every difference in the end-of-phase summary.

## 2. Product summary

A web-based clinic system for one dental practice (Trust Dental), used on computers, tablets and phones inside the clinic. It must:

- Schedule and track appointments
- Keep accurate, secure patient and dental records, including X-rays and documents
- Handle billing, payments, insurance, discounts and financial reports
- Send SMS reminders and messages (built last)
- Control access by role, and keep an audit trail of changes

**Users and roles:** Admin, Dentist, Receptionist, Accountant.

**Out of scope for now:** patient portal, online booking by patients, multi-branch support, inventory management, e-claims to insurers, payroll, a visual tooth chart (add later only if the client asks for it). Design the database so multi-branch could be added later (see `clinic_id` note in section 6), but do not build it.

## 3. Technology decisions

| Area | Choice |
| --- | --- |
| Backend | Laravel 12, PHP 8.2+ (confirm the PHP version available on Verpex before starting) |
| Database | MariaDB (use MariaDB locally too, not SQLite) |
| API | JSON REST API under `/api/v1`, Laravel Sanctum for authentication |
| Frontend | React with Vite and TypeScript, React Router, TanStack Query for data fetching |
| Styling | Tailwind CSS with shadcn/ui (Radix primitives), themed from docs/design/DESIGN.md. No other UI kit. |
| Forms | React Hook Form with Zod validation |
| PDFs (receipts, invoices) | barryvdh/laravel-dompdf (server-side, works on shared hosting) |
| Tests | Pest or PHPUnit on the backend. Vitest for frontend utilities. |
| SMS | Third-party gateway, built last, behind a provider interface |

**Repository layout:** a single repo with two folders, `backend/` (Laravel) and `frontend/` (React). Documentation in the root.

**Authentication approach:** Sanctum cookie-based SPA authentication, with the frontend and API on the same site (for example `app.example.com` and `api.example.com`, or the same domain with the API under `/api`). If this proves difficult on Verpex, fall back to Sanctum personal access tokens stored in memory, and record the change in `DECISIONS.md`.

**Build order:** the frontend is built first against a mock API that follows a written API contract (`docs/api-contract.md`). The Laravel backend is built after the frontend is signed off, to match that contract. Section 8 explains the method.

## 4. Design principles: simple, classic, usable

The owner wants the system to feel like a dependable, plain clinic system from before 2020, with just enough modern polish to look current. Ease of use matters more than visual novelty. Receptionists and dentists will use this all day.

**Design source of truth.** The approved visual design lives in `docs/design/` in the repo:

- `DESIGN.md`: exact colors, typography, spacing, corner radius, elevation, motion and voice rules. It overrides any visual guess made elsewhere in this plan.
- `screens/`: the Stitch HTML exports for login, receptionist dashboard, patients list, patient overview, appointments week view and invoice. These are visual references to match, not code to ship. Rebuild each screen from shadcn/ui components, and ignore the Tailwind CDN script and hard-coded values in the exports.
- `inspiration/`: the two dashboard images the owner liked.

**What the owner likes in the references:** the quick stat cards at the top of dashboards, the Quick actions buttons arranged in a grid, and the Upcoming appointments panel grouped by day. Use these three patterns on the dashboards, styled with the DESIGN.md tokens (stat cards are white with a thin border, not colored).

**Ban list (binding):** no gradients, glassmorphism or backdrop blur; no purple or violet; no emoji or Material icons (Lucide icons only, always beside a text label); no illustrations or hero banners; no corner radius above 6px on cards; no pastel or colored card backgrounds; no decorative or fake charts; no dark mode; no invented statistics; no lorem ipsum; no heavy shadows. Use only the colors defined in DESIGN.md.

**Layout**

- A fixed left sidebar with text labels and small icons: Dashboard, Patients, Appointments, Billing, Reports, SMS, Users, Settings. Show only what the user's role may access.
- A top bar with the page title, a global patient search box and the user menu.
- Content area uses clear page headers, then a table or a form. Nothing hidden behind clever gestures.
- On tablets and phones the sidebar collapses to a menu button. Tables scroll horizontally or collapse into stacked rows.

**Visual style**

- White and light grey surfaces, blue as the one primary color (a calm, medium blue such as #2563EB, defined once as a design token in the Tailwind config so it can be changed in one place), used for primary buttons, links, the active sidebar item and table header accents, dark grey text. Status colors only for meaning (green paid or completed, amber pending, red overdue or cancelled).
- Readable font size (16px base), generous click targets (at least 40px high buttons), clear focus states.
- Almost no animation. No dashboards crowded with charts. Show big numbers and simple tables.
- Icons always paired with text labels.

**Interaction**

- Tables are the main pattern: search box on top, filters beside it, sortable columns, pagination, a clear row action (View, Edit).
- Forms are single-column or two-column, labels above fields, required fields marked, inline error messages in plain language, one clear primary button (Save) and a secondary one (Cancel).
- Destructive actions need a confirmation dialog that names the item.
- Every list has an empty state that says what to do next.
- Success and error messages appear as small toasts, in plain words.
- Never make users re-type data the system already has (for example, pick a patient from search, do not type their name again).
- Keyboard friendly: tab order makes sense, Enter submits forms.

**Patient-centered navigation**

- The Patient page is the hub. It has tabs: Overview, Medical History, Treatment Plans, Visits, Files, Billing, Messages. Everything about a patient is reachable from there.

## 5. Roles and permissions

Enforce permissions in the API with Laravel Policies. The React app hides what a role cannot use, but the API is the real gate. Test this matrix.

| Area | Admin | Dentist | Receptionist | Accountant |
| --- | --- | --- | --- | --- |
| Users and roles | Full | None | None | None |
| Patients (demographics, contacts) | Full | View, edit | Create, view, edit | View (limited) |
| Medical and dental history | Full | Full | View | None |
| Treatment notes, plans | Full | Full | View | None |
| Files (X-rays, documents) | Full | Full | View and upload documents | None |
| Appointments | Full | View and edit own, view all | Full | View |
| Invoices and payments | Full | View | Create and take payments | Full |
| Discounts above a set limit, voids, refunds | Full | None | Request only | Full |
| Expenses and financial reports | Full | None | None | Full |
| SMS templates and logs | Full | None | Send, view logs | View logs |
| Audit logs | Full | None | None | View financial entries |
| Settings | Full | None | None | None |

The Accountant never sees clinical notes or medical history. Record the final matrix in `DECISIONS.md` if it changes.

## 6. Data model overview

Use migrations, Eloquent models, factories and seeders. Use `bigint` ids. Use soft deletes on patients, invoices and anything clinical (records are never hard-deleted through the app).

**Money rule:** store all amounts as integers in the smallest unit of the clinic currency (Ugandan shillings have no decimals, so store whole shillings). Currency comes from a setting, default UGX. Never use floats for money.

**Core tables**

- `users`: name, email, phone, password, role (admin, dentist, receptionist, accountant), is\_active, last\_login\_at
- `patients`: patient\_number (auto, for example TD-000123), first\_name, last\_name, date\_of\_birth, gender, phone, alternative\_phone, email, address, occupation, national\_id (optional), notes, registered\_by
- `emergency_contacts`: patient\_id, name, relationship, phone
- `medical_histories`: patient\_id, allergies, current\_medications, chronic\_conditions, previous\_surgeries, is\_pregnant, smoker, other\_notes, updated\_by (one current record per patient, with changes tracked in the audit log)
- `dental_histories`: patient\_id, last\_dental\_visit, chief\_complaint\_at\_registration, previous\_treatments, habits, notes
- `appointments`: patient\_id, dentist\_id, starts\_at, ends\_at, status (scheduled, confirmed, checked\_in, in\_progress, completed, cancelled, no\_show), reason, notes, created\_by
- `visits`: patient\_id, appointment\_id (nullable), dentist\_id, visited\_at, chief\_complaint, diagnosis, treatment\_notes, teeth\_treated (free text such as 16, 26), follow\_up\_date
- `treatment_plans`: patient\_id, dentist\_id, title, status (proposed, accepted, in\_progress, completed, cancelled), notes
- `treatment_plan_items`: treatment\_plan\_id, service\_id, tooth\_number (nullable), description, quantity, unit\_price, status (planned, completed, cancelled), completed\_at, visit\_id (nullable)
- `patient_files`: patient\_id, visit\_id (nullable), category (xray, photo, document, consent, other), original\_name, stored\_path, mime\_type, size, uploaded\_by, description
- `services`: name, code, category, default\_price, is\_active
- `insurance_providers`: name, contact, notes, is\_active
- `patient_insurances`: patient\_id, insurance\_provider\_id, member\_number, policy\_number, coverage\_notes, is\_active
- `invoices`: invoice\_number (auto), patient\_id, visit\_id (nullable), issued\_at, due\_date, subtotal, discount\_amount, discount\_reason, insurance\_amount, total, amount\_paid, balance, status (draft, issued, partially\_paid, paid, void), created\_by
- `invoice_items`: invoice\_id, service\_id (nullable), treatment\_plan\_item\_id (nullable), description, quantity, unit\_price, line\_total
- `payments`: receipt\_number (auto), invoice\_id, patient\_id, amount, method (cash, card, mobile\_money, insurance, other), reference, paid\_at, received\_by, notes
- `expense_categories`: name
- `expenses`: expense\_category\_id, description, amount, expense\_date, payment\_method, reference, recorded\_by
- `sms_templates`: name, event\_type, body (with placeholders), is\_active
- `sms_messages`: patient\_id (nullable), phone, body, event\_type, status (queued, sent, delivered, failed), provider\_message\_id, error, sent\_at, delivered\_at, created\_by
- `audit_logs`: user\_id, action, auditable\_type, auditable\_id, old\_values (json), new\_values (json), ip\_address, user\_agent, created\_at
- `settings`: key, value (clinic name, address, phone, logo, currency, invoice footer, reminder timing, discount approval limit)

**Future multi-branch note:** do not add `clinic_id` everywhere now. Keep the code organized so adding it later is possible. Record nothing about branches in the UI.

## 7. API conventions

- Prefix all routes with `/api/v1`. Use resource controllers, Form Request classes for validation, and API Resource classes for output.
- Business logic goes in service classes (for example `InvoiceService`, `AppointmentService`), not in controllers.
- Consistent JSON error shape: `{ "message": "...", "errors": { "field": ["..."] } }`.
- Paginate every list endpoint (default 20 per page) and support `search`, `sort` and simple filters.
- Wrap multi-step money and clinical writes in database transactions.
- Authorize every controller action with a Policy.
- Generate numbers (patient, invoice, receipt) safely so two users cannot get the same number.
- Uploaded files are stored on a private disk, not in `public/`, and are served only through an authenticated, authorized endpoint.
- Log every create, update and delete of audited models into `audit_logs` using a reusable trait or observer. Also log logins, failed logins, and opening of a patient's clinical record.

**Contract first.** Every endpoint is described in `docs/api-contract.md` before it is built, including role access, request fields, response shape, validation errors and pagination. The mock API (Part A) and the Laravel API (Part B) both follow it. After Phase 9 the contract is frozen: a change needs a note in `DECISIONS.md` and the owner's approval.

## 8. Implementation phases

The system is built in two parts. **Part A (Phases 0 to 9)** builds the complete React frontend against a mock API. **Part B (Phases 10 to 17)** builds the Laravel backend to match the frontend's API contract, deploys it, and adds SMS last. The owner signs off the frontend before any backend work starts.

### How the frontend-first build works

- **API contract first.** Phase 0 produces `docs/api-contract.md`: every endpoint with method, path, role access, request fields, response shape, validation errors and pagination, derived from sections 5 to 7. Both the mock API and the real backend follow it. Any change to it is noted in `DECISIONS.md`.
- **Mock API with MSW (Mock Service Worker).** The browser intercepts API calls and answers them from a seeded in-memory database kept in `frontend/src/mocks/`. Seed realistic Ugandan clinic demo data (local names, UGX amounts, several dentists, a few months of history). Mock data persists in the browser's localStorage so reviews survive refreshes, and Settings has a "Reset demo data" button (mock mode only).
- **The mocks behave like the real thing.** They enforce the role permission matrix (return 403), validation (422), pagination, search and filters, appointment conflicts, invoice and payment math, and plan-item billing rules. Anything a screen depends on must work in the mock.
- **One API layer.** All requests go through typed functions in `frontend/src/api/`, with TypeScript types matching the contract. No component calls `fetch` directly, so switching from mock to real changes no component code.
- **Switching to the real backend, module by module.** The env variable `VITE_MOCKED_MODULES` lists the modules still served by mocks (for example `patients,appointments,clinical`). When a backend phase finishes a module, remove it from the list and fix any mismatch. Fix the backend to match the contract unless the contract is wrong, in which case record it in `DECISIONS.md` and ask the owner.
- **Real-world behavior in mock mode.** The API client already handles CSRF, cookies, 401 redirects and error shapes, so moving from mock authentication to Sanctum is a configuration change. File uploads in mock mode are stored in the browser (object URLs or IndexedDB).

**Part A: Frontend with mock API**

### Phase 0: Frontend setup, API contract and mock layer

**Goal:** a working React skeleton, the contract, and the mock API, so every later screen can be built and tested.

**Tasks**

- Create the repo with `frontend/`, an empty `backend/` folder with a one-line README, `docs/`, `README.md`, `PROGRESS.md` and `DECISIONS.md`.
- Create the Vite React TypeScript app with Tailwind, shadcn/ui, React Router, TanStack Query, React Hook Form and Zod. Copy the tokens from docs/design/DESIGN.md (colors, type scale, radius, spacing) into the Tailwind config and the shadcn theme variables, and use Inter as the font.
- Build the shared UI components: Button, Input, Select, Textarea, DatePicker, Table with pagination and sorting, Modal, ConfirmDialog, Toast, Tabs, Badge, EmptyState, PageHeader, FormField, SearchInput, MoneyInput and money and date formatters.
- Build the app shell: sidebar, top bar with global patient search and user menu, responsive behavior, and a placeholder page for each module.
- Build the API client layer and typed API modules.
- Write the first full draft of `docs/api-contract.md` for every module in the brief.
- Set up MSW, the seeded mock database, and mock login for the four roles.
- Implement the `can(role, action)` permission helper from the section 5 matrix.

**Style guide gate:** build a `/styleguide` page that shows every shared component in every state (default, hover, focus, disabled, error), the color tokens, the type scale, badges, tables, forms and the three dashboard patterns (stat card, quick actions grid, upcoming appointments panel). Then stop and wait for the owner to approve it before building any module screens.

**Acceptance**

- `npm run dev` starts the app with mocks on, and the README explains every command.
- The shell looks right on desktop, tablet and phone widths.
- Logging in as each of the four seeded users shows the right sidebar items.
- The contract file covers every endpoint the later phases need.

### Phase 1: Login, roles and users screens

**Goal:** secure-feeling access flow and user administration.

**Tasks**

- Login page, logout, change password, forgot and reset password screens, and a session timeout warning after inactivity.
- Route guards and role-based menus. A clear "You do not have access" page for blocked routes.
- Users module (Admin only): list, create, edit, deactivate, assign role, reset password.
- Handle 401, 403 and 422 responses everywhere in plain language.
- Mock rules: deactivated users cannot log in, repeated failed logins show a lockout message.

**Acceptance**

- Each role sees only its allowed menus and routes.
- Admin can manage users fully in mock mode.
- Error and empty states are readable.

### Phase 2: Patient screens

**Goal:** register and find patients fast.

**Tasks**

- Patients list with search (name, phone, patient number), filters and pagination, and the global search box that jumps to a patient.
- Register and edit patient form: personal details, contact, address, demographics. Duplicate warning on registration (same phone and similar name).
- Emergency contacts (add, edit, remove).
- Medical history and dental history forms.
- Patient page with the tabs from section 4. Overview shows key details, allergies highlighted at the top, upcoming appointments, outstanding balance and recent visits. Other tabs show placeholders until their phase.
- Printable patient registration summary.

**Golden screen:** the patients list and the patient page are the reference for every later screen (toolbar, table density, tabs, forms, badges, spacing). Stop for the owner's approval at the end of this phase, and match these patterns from then on.

**Acceptance**

- A receptionist can register a patient in under a minute with only the essential fields required.
- Allergies and serious conditions are visible at the top of the patient page.
- The Accountant sees limited demographics only, and no medical history.

### Phase 3: Appointment screens

**Goal:** scheduling that is quick and clear.

**Tasks**

- Appointments list (today, upcoming, by dentist, by status) and a simple calendar (day and week, per dentist).
- Create, edit, reschedule and cancel, from the calendar or from a patient page.
- Show the conflict message when a dentist is double-booked, and suggest the next free slot.
- Status workflow with one-click actions: scheduled, confirmed, checked in, in progress, completed, cancelled, no-show.
- Dentist's "today's queue" view. Appointments tab on the patient page.

**Acceptance**

- Overlapping bookings for one dentist are blocked in the mock with a clear message.
- A receptionist can check a patient in with one click, and a dentist sees today's patients in order.

### Phase 4: Clinical record screens

**Goal:** the dentist's workspace: visits, treatment plans, files.

**Tasks**

- Visits: start from a checked-in appointment or manually; complaint, diagnosis, treatment notes, teeth treated (a simple tooth number field, no visual chart), follow-up date. Visit history timeline on the patient page.
- Treatment plans: create from the service list, add items with tooth and price, show progress (items completed of total), accept, complete and cancel items. Completing an item attaches it to the visit and makes it billable.
- Files: upload X-rays, photos and documents with category and description, thumbnail grid and an image viewer, with type and size limits.
- Receptionists view but do not edit clinical content. Accountants do not see it.

**Acceptance**

- A dentist can complete a typical visit (notes, plan item, X-ray upload) quickly on a tablet.
- Role limits from section 5 are enforced in the mock.

### Phase 5: Billing and payment screens

**Goal:** clear invoices, payments and balances.

**Tasks**

- Services price list and insurance providers screens. Patient insurance details on the patient page.
- Create an invoice from a visit or from completed plan items (automatic lines), or manually.
- Discounts (amount or percent, with reason), with an approval step above the configured limit.
- Insurance handling: insurer portion and patient portion, with insurance payments recorded separately.
- Record payments (cash, card, mobile money, insurance, other), including partial payments, and show a receipt. Void with a reason, and payment reversal with a reason.
- Print-friendly invoice and receipt pages (A4 and narrow receipt width).
- Patient Billing tab and an outstanding balances list.

**Acceptance**

- Totals, discounts, insurance portions and balances are always correct in the mock, with unit tests for the money logic.
- A completed plan item cannot be billed twice.

### Phase 6: Expenses and report screens

**Goal:** the clinic can see its money.

**Tasks**

- Expenses and categories screens (Admin and Accountant).
- Reports with date range filters: daily revenue, monthly income, income by payment method and by service, outstanding balances, expenses by category, and income minus expenses. Each shows a table and a summary line.
- Export to CSV in the browser, and print styles for saving as PDF. Daily cash summary for end of day.

**Acceptance**

- Report totals match the underlying mock payments and expenses.
- Only Admin and Accountant can open reports.

### Phase 7: SMS, audit log and settings screens

**Goal:** the remaining modules in the brief, as screens.

**Tasks**

- SMS: templates list and editor with placeholder preview, manual send from a patient page and from a Messages screen, SMS log with status (queued, sent, delivered, failed) and resend, per-patient opt-out, and toggles for each automation. In mock mode, messages are recorded with simulated statuses.
- Audit log screen (Admin): filter by user, date, action and record type, with old and new values shown readably. Accountants see financial entries only.
- Settings (Admin): clinic details and logo, currency, working hours, appointment duration, invoice footer, reminder timing, discount approval limit.

**Acceptance**

- Every screen implied by the client's brief exists and is reachable by the right role.

### Phase 8: Dashboards

**Goal:** a useful first screen for each role. Keep these simple.

- **Admin:** today's appointments, today's revenue, outstanding balances, new patients this month, recent activity.
- **Dentist:** today's queue, next patient, patients waiting, my pending treatment plans.
- **Receptionist:** today's appointments with check-in buttons, quick register patient, quick take payment, appointments needing confirmation.
- **Accountant:** today's and this month's income, outstanding balances, recent payments, recent expenses.

Every dashboard uses the same building blocks, matching the owner's references: a row of four quick stat cards at the top (a number, a label and one line of context), a Quick actions panel of icon-and-label buttons in a grid, and an Upcoming appointments panel grouped by Today and Tomorrow showing time, patient name and reason. Keep tables short. No decorative charts: at most one plain chart per dashboard, and none if it does not help.

**Acceptance**

- Each dashboard shows only data its role may see, and loads quickly with the seeded data.

### Phase 9: Frontend review, polish and sign-off

**Goal:** a finished, approved frontend and a frozen API contract.

**Tasks**

- Walk each role's daily tasks end to end and remove unnecessary clicks: register, book, check in, treat, bill, take payment, print receipt.
- Consistent wording, helpful empty states, clear errors, loading states.
- Full responsive pass on desktop, tablet and phone. Print styles for patient summary, invoices and receipts.
- Accessibility basics: contrast, labels, focus order, keyboard use.
- Frontend tests for validation, money and date helpers, and the permission helper.
- Reconcile `docs/api-contract.md` with what the screens actually use, mark it version 1.0, and list every endpoint the backend must build.
- Produce a usability walkthrough checklist for the owner and the client.

**Acceptance**

- The owner signs off the frontend on mock data. The contract is frozen.

**Part B: Backend and release**

Every backend phase follows the same method: build the migrations, models, policies, services and endpoints for its module exactly as the contract says; write feature tests, including a check that each response matches the contract; then remove the module from `VITE_MOCKED_MODULES`, run the real frontend against it, and fix mismatches.

### Phase 10: Backend setup, authentication, users and audit foundation

**Tasks**

- Install Laravel 12 in `backend/`, configure MariaDB, add `.env.example`, Sanctum, CORS and cookie-based SPA authentication.
- Migrations and seeders for users, audit logs and settings. Role enum and Policies from the section 5 matrix.
- Endpoints: login, logout, current user, change and reset password, users CRUD, settings.
- Login throttling and temporary lockout after repeated failures. Deactivated users cannot log in.
- Reusable audit trait or observer, logging create, update and delete with old and new values, plus logins and failed logins.
- Switch the auth, users and settings modules to the real API.

**Acceptance**

- Login works through the real frontend for all four roles. Each role gets 403 where the matrix says so, with permission tests.
- User changes, logins and failed logins appear in `audit_logs`.

### Phase 11: Patients and appointments API

**Tasks**

- Migrations, models, endpoints and policies for patients, emergency contacts, medical and dental histories, and appointments, with search, filters and pagination.
- Safe generation of patient numbers. Duplicate warning check.
- Appointment conflict detection per dentist, status transitions, and next free slot suggestion.
- Audit patient and appointment changes. Switch both modules to the real API.

**Acceptance**

- Overlap rejection, status transitions and rescheduling are covered by tests.
- The frontend works end to end on real data with no mock for these modules.

### Phase 12: Clinical records API and private files

**Tasks**

- Visits, treatment plans and plan items, and patient files.
- Files stored on a private disk with randomized names, type sniffing and size limits, and served only through an authorized endpoint. Opening a clinical file is audited.
- Completing a plan item attaches it to the visit and flags it billable.
- Audit all clinical edits with old and new values. Switch the module to the real API.

**Acceptance**

- Files cannot be reached by direct URL without logging in. The Accountant cannot reach clinical routes. Tests cover both.

### Phase 13: Billing, payments, expenses and reports API

**Tasks**

- Services, insurance providers, patient insurance, invoices and items, payments, expense categories and expenses.
- Money stored as integers. Invoice and payment math in service classes inside database transactions, with safe numbering for invoices and receipts.
- Discount limit approval, insurance portions, partial payments, voids and reversals with reasons. A plan item cannot be billed twice. Payments are never deleted.
- Report endpoints with date ranges. Server-side PDF invoices and receipts (dompdf).
- Audit everything. Switch the module to the real API.

**Acceptance**

- Unit and feature tests cover totals, discounts, insurance, partial payments, voids, reversals and no double billing.
- Report totals match the sum of underlying payments and expenses in tests.

### Phase 14: Dashboards, security hardening and backups

**Tasks**

- Dashboard endpoints per role, and the full audit log endpoint with filters.
- Review every route against the permission matrix and add missing tests.
- Encrypt sensitive fields at rest where practical (for example national ID, with Laravel's encrypted casts) and document which ones.
- Security headers, secure and HttpOnly cookies, HTTPS enforcement, CSRF, rate limiting, session timeout.
- Backups: a scheduled command that dumps the database and archives uploaded files into dated compressed files, keeps the last N, and has documented restore steps. Document an offsite copy procedure.
- Remove `VITE_MOCKED_MODULES` entries entirely. Mocks stay in the repo for development only.

**Acceptance**

- A backup restores into a clean database and the app works.
- No clinical route or file is reachable without the right role.
- The audit log covers all create, update and delete operations on audited models.

### Phase 15: Staging deployment on Verpex

**Goal:** the system running on the real host for client testing, before SMS.

**Tasks**

- Confirm with the owner what Verpex provides: PHP version and extensions, MariaDB version, SSH, cron, subdomains, file permissions, SSL.
- Write a step-by-step deployment guide for that environment: build the React app, upload it, place Laravel outside the public web root with the public folder mapped correctly, set the production `.env`, run migrations, set storage permissions, cache config and routes.
- Configure the Laravel scheduler through a single cron entry. If the host does not allow persistent queue workers, use the database queue driven by the scheduler.
- Set `APP_DEBUG=false`, production logging and HTTPS. Provide a repeatable update checklist.
- Seed only the first Admin user and base data (services, categories, settings), not demo data.

**Acceptance**

- The staging site works over HTTPS, login works, file uploads work, PDFs generate, and backups run by cron.

### Phase 16: SMS integration (last)

The owner supplies the SMS provider account and API keys. Until then, build and test with a fake provider that records messages in the database. The SMS screens already exist from Phase 7.

**Tasks**

- `SmsProvider` interface with `send` and delivery status handling (webhook or polling). Implement `FakeSmsProvider` and the real provider the owner chooses.
- Phone number normalization and validation for Uganda (+256).
- Template rendering with placeholders (patient name, appointment date and time, dentist, clinic name, balance).
- Automated messages through the scheduler: appointment confirmation on booking, reminder before the appointment (configurable lead time), payment reminders for outstanding balances, and post-treatment follow-up.
- Manual SMS from the patient page and Messages screen, SMS log with delivery status, error text and resend for failed items.
- Respect patient opt-out and quiet hours. Do not send duplicates, and do not send reminders for cancelled appointments.
- Switch the SMS module to the real API.

**Acceptance**

- With the fake provider, every automation produces the right message once.
- With real test credentials, a message is sent and its status updates.
- Failures are visible and retryable. API keys exist only in `.env`.

### Phase 17: Final testing and handover

**Tasks**

- Run the full backend and frontend test suites, fix failures, and run a final permission matrix audit.
- User acceptance walkthrough with the owner and the client on the staging site.
- Short user guides per role (Admin, Dentist, Receptionist, Accountant) and an admin and maintenance guide (backups, restore, updates, adding users).
- Final production deployment, production data setup and a rollback plan.
- Tag version 1.0.

**Acceptance**

- The client signs off against the original brief: every requirement in section 10 is working.

## 9. Testing requirements

The agent must write automated tests for these areas at minimum:

- Permissions: every role against every protected endpoint family.
- Appointments: overlap rejection, status transitions, rescheduling.
- Billing: invoice totals, discount and insurance math, partial payments, status changes, voids and reversals, no double billing of a plan item.
- Reports: totals match underlying records.
- Audit: create, update and delete produce audit entries with correct values.
- Files: unauthorized users cannot download clinical files.
- SMS: template rendering, duplicate prevention, quiet hours, delivery status updates.

For the frontend, test form validation helpers and any money or date formatting utilities. Provide manual acceptance checklists for screens.

## 10. Requirements traceability

Every item in the client's brief maps to a phase:

| Client requirement | Frontend phase | Backend phase |
| --- | --- | --- |
| Patient registration, personal details, contacts, demographics | 2 | 11 |
| Medical and dental history, emergency contacts, visit history | 2, 4 | 11, 12 |
| Appointment scheduling and tracking | 3 | 11 |
| Digital dental records and treatment notes | 4 | 12 |
| Upload and storage of X-rays, images, documents | 4 | 12 |
| Treatment plans and progress tracking | 4 | 12 |
| Secure access control, audit trail | 1, 7 | 10, 14 |
| Automated billing, invoices, receipts | 5 | 13 |
| Payments (cash, card, insurance), balances and history | 5 | 13 |
| Discounts and insurance handling | 5 | 13 |
| Financial reports (daily, monthly, expenses) | 6 | 13 |
| SMS reminders, payment reminders, follow-ups | 7 (screens) | 16 |
| Custom SMS templates and delivery status | 7 (screens) | 16 |
| Roles: Admin, Dentist, Receptionist, Accountant | 1 | 10 |
| Secure login, encryption and backup | 1 | 10, 14 |
| Activity logs and audit trails | 7 | 10, 14 |
| Web access on computers, tablets and phones | 0, 9 | 15 |

## 11. Items the owner must provide

- Verpex hosting details (PHP, MariaDB, SSH, cron, SSL, domain or subdomain)
- SMS provider account and API credentials (before Phase 11)
- Trust Dental's logo, address, contact details, currency, working hours
- The service price list and insurance providers
- A decision on the discount approval limit and which payment methods to support
- Confirmation of a few open questions with the client: whether national ID is collected, whether mobile money is a payment method, what a typical appointment length is, and how many dentists work at the same time

## 12. First instruction to the agent

Start with Phase 0 (frontend setup, API contract and mock layer). Build only the frontend until Phase 9 is signed off. When it is complete, stop, run its acceptance checks, update `PROGRESS.md`, and report. Do not begin Phase 1 until the owner approves.
