# Trust Dental Record System — API Contract

**Version:** 1.0 (Frozen at Phase 9 sign-off — changes require an entry in `DECISIONS.md` and owner approval)  
**Base URL:** `/api/v1`  
**Authentication:** Laravel Sanctum cookie-based SPA authentication (`GET /sanctum/csrf-cookie` before mutating requests).  
**Content-Type:** `application/json` (except file uploads: `multipart/form-data`, and PDF downloads: `application/pdf`).

---

## 1. Global Conventions

### Money & Numbers
- All monetary amounts are **integers** in whole Ugandan Shillings (`UGX`), with no decimal places (e.g., `150000` for `UGX 150,000`). Floats are never used.
- Timestamps are ISO 8601 strings with timezone offset (e.g., `2026-12-08T09:00:00+03:00`). Dates without time use `YYYY-MM-DD`.

### Pagination Envelope (all list endpoints)
Default `per_page=20` (max `100`). Query parameters: `page`, `per_page`, `search`, `sort` (e.g. `created_at` or `-created_at`), plus endpoint-specific filters.

```json
{
  "data": [ /* resource items */ ],
  "meta": {
    "current_page": 1,
    "per_page": 20,
    "total": 48,
    "last_page": 3
  }
}
```

### Standard Error Envelope
Used for `400`, `401`, `403`, `404`, `409`, `422`, `423`, `429`:

```json
{
  "message": "The given data was invalid.",
  "errors": {
    "phone": ["Enter a valid Ugandan phone number (+256...)."]
  }
}
```

- `401 Unauthenticated`: session missing or expired. Frontend redirects to `/login`.
- `403 Forbidden`: authenticated user's role lacks permission for the resource/action.
- `409 Conflict`: business-rule conflict (e.g. overlapping dentist appointment, already-billed plan item).
- `422 Unprocessable Entity`: validation error with per-field `errors`.
- `429 Too Many Requests`: login throttle / temporary lockout.

---

## 2. Authentication (`/auth`)

| Method | Path | Roles | Description |
| --- | --- | --- | --- |
| `POST` | `/auth/login` | Public | Authenticate with email + password; sets session cookie. |
| `POST` | `/auth/logout` | Any authenticated | Ends session. |
| `GET` | `/auth/me` | Any authenticated | Returns current authenticated user. |
| `PUT` | `/auth/password` | Any authenticated | Change own password (`current_password`, `password`, `password_confirmation`). |
| `POST` | `/auth/forgot-password` | Public | Request password reset link (`email`). |
| `POST` | `/auth/reset-password` | Public | Complete reset (`token`, `email`, `password`, `password_confirmation`). |

**`POST /auth/login` Request:**
```json
{ "email": "brenda.nakato@trustdental.ug", "password": "Password123!" }
```
**`POST /auth/login` Response (`200`):**
```json
{
  "data": {
    "id": 3,
    "name": "Nakato Brenda",
    "email": "brenda.nakato@trustdental.ug",
    "phone": "+256 772 200 103",
    "role": "receptionist",
    "is_active": true,
    "last_login_at": "2026-12-08T08:05:00+03:00"
  }
}
```
**Errors:** `422` invalid credentials, `403` account deactivated, `429` locked out after repeated failed logins.

---

## 3. Users (`/users`) — Admin only

| Method | Path | Roles | Description |
| --- | --- | --- | --- |
| `GET` | `/users` | Admin | Paginated user list (`search`, `role`, `is_active`, `sort`). |
| `POST` | `/users` | Admin | Create staff account (`name`, `email`, `phone`, `role`, `password`). |
| `GET` | `/users/:id` | Admin | Get single user. |
| `PUT` | `/users/:id` | Admin | Update user details or role. |
| `POST` | `/users/:id/deactivate` | Admin | Deactivate user (cannot deactivate self). |
| `POST` | `/users/:id/activate` | Admin | Reactivate user. |
| `POST` | `/users/:id/reset-password` | Admin | Set temporary password for user. |
| `GET` | `/dentists` | Any authenticated | Lightweight list of active dentists (`id`, `name`) for scheduling dropdowns. |

---

## 4. Patients (`/patients`)

| Method | Path | Roles | Description |
| --- | --- | --- | --- |
| `GET` | `/patients` | Admin, Dentist, Receptionist, Accountant (limited fields) | Paginated list. Filters: `search` (name, phone, `patient_number`), `balance` (`all\|outstanding\|clear`), `last_visit` (`any\|30d\|6m`), `sort`. |
| `POST` | `/patients/check-duplicate` | Admin, Receptionist | Check potential duplicate by `phone` and `first_name`/`last_name`. Returns `{ matches: PatientSummary[] }`. |
| `POST` | `/patients` | Admin, Receptionist | Register patient. Auto-generates `patient_number` (`TD-000123`). |
| `GET` | `/patients/:id` | Admin, Dentist, Receptionist, Accountant (limited) | Patient details + summary (`outstanding_balance`, `allergies_summary`, `upcoming_appointments`, `recent_visits`). Accountant receives demographics + billing summary only (no clinical/allergy fields). |
| `PUT` | `/patients/:id` | Admin, Dentist, Receptionist | Update demographics & contacts. |
| `DELETE` | `/patients/:id` | Admin | Soft-delete patient. |
| `GET` | `/patients/:id/emergency-contacts` | Admin, Dentist, Receptionist | List emergency contacts. |
| `POST` | `/patients/:id/emergency-contacts` | Admin, Dentist, Receptionist | Add emergency contact (`name`, `relationship`, `phone`). |
| `PUT` | `/patients/:id/emergency-contacts/:contactId` | Admin, Dentist, Receptionist | Update emergency contact. |
| `DELETE` | `/patients/:id/emergency-contacts/:contactId` | Admin, Dentist, Receptionist | Remove emergency contact. |
| `GET` | `/patients/:id/medical-history` | Admin, Dentist, Receptionist | Get current medical history (403 for Accountant). |
| `PUT` | `/patients/:id/medical-history` | Admin, Dentist | Upsert medical history (`allergies`, `current_medications`, `chronic_conditions`, `previous_surgeries`, `is_pregnant`, `smoker`, `other_notes`). Audited. |
| `GET` | `/patients/:id/dental-history` | Admin, Dentist, Receptionist | Get dental history (403 for Accountant). |
| `PUT` | `/patients/:id/dental-history` | Admin, Dentist | Upsert dental history (`last_dental_visit`, `chief_complaint_at_registration`, `previous_treatments`, `habits`, `notes`). Audited. |

**Patient Resource Shape:**
```json
{
  "id": 101,
  "patient_number": "TD-000123",
  "first_name": "Grace",
  "last_name": "Namukasa",
  "full_name": "Namukasa Grace",
  "date_of_birth": "1992-03-12",
  "gender": "female",
  "phone": "+256 772 123 456",
  "alternative_phone": null,
  "email": "grace.namukasa@gmail.com",
  "address": "Plot 18, Ntinda Stretcher Road, Kampala",
  "occupation": "Accountant",
  "national_id": "CF92014102941K",
  "notes": null,
  "sms_opt_out": false,
  "last_visit_at": "2026-11-24T10:00:00+03:00",
  "outstanding_balance": 180000,
  "allergies": "Penicillin",
  "registered_by": 3,
  "created_at": "2025-08-14T09:12:00+03:00"
}
```

---

## 5. Appointments (`/appointments`)

Statuses: `scheduled`, `confirmed`, `checked_in`, `in_progress`, `completed`, `cancelled`, `no_show`.

| Method | Path | Roles | Description |
| --- | --- | --- | --- |
| `GET` | `/appointments` | All authenticated | List appointments. Filters: `date`, `from`, `to`, `dentist_id`, `patient_id`, `status`, `search`, `sort`. |
| `POST` | `/appointments` | Admin, Receptionist | Book appointment (`patient_id`, `dentist_id`, `starts_at`, `ends_at`, `reason`, `notes`). Returns `409` with `next_free_slot` if dentist is double-booked. |
| `GET` | `/appointments/:id` | All authenticated | Single appointment details. |
| `PUT` | `/appointments/:id` | Admin, Receptionist, Dentist (own only) | Edit or reschedule appointment. Enforces overlap check. |
| `PATCH` | `/appointments/:id/status` | Admin, Receptionist, Dentist (own only) | Transition status (`status`, optional `notes`). |
| `GET` | `/appointments/next-free-slot` | Admin, Receptionist, Dentist | Query `dentist_id`, `date`, `duration_minutes`. Returns `{ starts_at, ends_at }`. |

**`409 Conflict` Response on Double-Booking:**
```json
{
  "message": "Dr. Nabukenya Ruth already has an appointment from 09:00 to 09:45.",
  "errors": {
    "starts_at": ["Selected time overlaps with an existing appointment."]
  },
  "next_free_slot": {
    "starts_at": "2026-12-08T09:45:00+03:00",
    "ends_at": "2026-12-08T10:15:00+03:00"
  }
}
```

---

## 6. Clinical Records (`/visits`, `/treatment-plans`, `/files`)

Accountant receives `403 Forbidden` on all clinical endpoints.

| Method | Path | Roles | Description |
| --- | --- | --- | --- |
| `GET` | `/patients/:id/visits` | Admin, Dentist, Receptionist | Paginated visit history for a patient. |
| `POST` | `/patients/:id/visits` | Admin, Dentist | Create visit (`appointment_id?`, `dentist_id`, `visited_at`, `chief_complaint`, `diagnosis`, `treatment_notes`, `teeth_treated`, `follow_up_date`). |
| `GET` | `/visits/:id` | Admin, Dentist, Receptionist | Get single visit. |
| `PUT` | `/visits/:id` | Admin, Dentist | Update visit notes. Audited. |
| `GET` | `/patients/:id/treatment-plans` | Admin, Dentist, Receptionist | List treatment plans with nested `items`. |
| `POST` | `/patients/:id/treatment-plans` | Admin, Dentist | Create plan (`title`, `notes`, `items[]`). |
| `PUT` | `/treatment-plans/:id` | Admin, Dentist | Update plan status (`proposed\|accepted\|in_progress\|completed\|cancelled`) or details. |
| `POST` | `/treatment-plans/:id/items` | Admin, Dentist | Add item (`service_id`, `tooth_number?`, `description`, `quantity`, `unit_price`). |
| `PATCH` | `/treatment-plan-items/:id/complete` | Admin, Dentist | Mark item `completed` and attach `visit_id`; flags item as billable. |
| `PATCH` | `/treatment-plan-items/:id/cancel` | Admin, Dentist | Cancel a planned item. |
| `GET` | `/patients/:id/files` | Admin, Dentist, Receptionist | List uploaded files (`category`: `xray\|photo\|document\|consent\|other`). |
| `POST` | `/patients/:id/files` | Admin, Dentist (all categories), Receptionist (`document\|consent\|other` only) | Multipart upload (`file`, `category`, `description`, `visit_id?`). Enforces MIME type and max size (10 MB). |
| `GET` | `/files/:id/download` | Admin, Dentist, Receptionist | Authenticated binary stream of private file; logs audit entry. |
| `DELETE` | `/files/:id` | Admin, Dentist | Soft-delete file. |

---

## 7. Services & Insurance (`/services`, `/insurance-providers`)

| Method | Path | Roles | Description |
| --- | --- | --- | --- |
| `GET` | `/services` | All authenticated | List clinic services (`search`, `category`, `is_active`). |
| `POST` | `/services` | Admin, Accountant | Create service (`name`, `code`, `category`, `default_price`, `is_active`). |
| `PUT` | `/services/:id` | Admin, Accountant | Update service. |
| `GET` | `/insurance-providers` | All authenticated | List insurance providers. |
| `POST` | `/insurance-providers` | Admin, Accountant | Create provider (`name`, `contact`, `notes`, `is_active`). |
| `PUT` | `/insurance-providers/:id` | Admin, Accountant | Update provider. |
| `GET` | `/patients/:id/insurances` | All authenticated | List patient's insurance policies. |
| `POST` | `/patients/:id/insurances` | Admin, Receptionist, Accountant | Attach insurance to patient (`insurance_provider_id`, `member_number`, `policy_number`, `coverage_notes`). |
| `PUT` | `/patients/:id/insurances/:insId` | Admin, Receptionist, Accountant | Update or deactivate policy. |

---

## 8. Billing, Invoices & Payments (`/invoices`, `/payments`)

Invoice statuses: `draft`, `issued`, `partially_paid`, `paid`, `void`.  
Payment methods: `cash`, `card`, `mobile_money`, `insurance`, `other`.

| Method | Path | Roles | Description |
| --- | --- | --- | --- |
| `GET` | `/invoices` | All authenticated | Paginated invoices (`search`, `patient_id`, `status`, `from`, `to`, `outstanding_only`, `sort`). |
| `POST` | `/invoices` | Admin, Receptionist, Accountant | Create invoice from manual lines, a `visit_id`, or completed `treatment_plan_item_ids`. Returns `409` if any plan item was already billed. Enforces discount approval limit. |
| `GET` | `/invoices/:id` | All authenticated | Invoice with `items[]` and `payments[]`. |
| `PUT` | `/invoices/:id` | Admin, Accountant | Update draft invoice or apply approved discount. |
| `POST` | `/invoices/:id/void` | Admin, Accountant | Void invoice with required `reason`. |
| `GET` | `/invoices/:id/pdf` | All authenticated | Server-side PDF invoice (`application/pdf`). |
| `POST` | `/invoices/:id/payments` | Admin, Receptionist, Accountant | Record payment (`amount`, `method`, `reference?`, `paid_at`, `notes?`). Auto-generates `receipt_number` (`RCP-000812`) and recalculates `amount_paid`, `balance`, `status`. |
| `GET` | `/payments` | Admin, Receptionist, Accountant | Paginated payments (`from`, `to`, `method`, `patient_id`). |
| `POST` | `/payments/:id/reverse` | Admin, Accountant | Record a payment reversal with required `reason` (payments are never deleted). |
| `GET` | `/payments/:id/receipt-pdf` | All authenticated | Server-side PDF receipt (`format=a4\|narrow`). |

---

## 9. Expenses & Financial Reports (`/expenses`, `/reports`) — Admin & Accountant only

| Method | Path | Roles | Description |
| --- | --- | --- | --- |
| `GET` | `/expense-categories` | Admin, Accountant | List expense categories. |
| `POST` | `/expense-categories` | Admin, Accountant | Create category (`name`). |
| `GET` | `/expenses` | Admin, Accountant | Paginated expenses (`from`, `to`, `expense_category_id`, `payment_method`, `search`). |
| `POST` | `/expenses` | Admin, Accountant | Record expense (`expense_category_id`, `description`, `amount`, `expense_date`, `payment_method`, `reference?`). |
| `PUT` | `/expenses/:id` | Admin, Accountant | Update expense. |
| `DELETE` | `/expenses/:id` | Admin, Accountant | Soft-delete expense. |
| `GET` | `/reports/revenue` | Admin, Accountant | Daily/monthly revenue summary (`from`, `to`, `group_by=day\|month`). |
| `GET` | `/reports/income-by-method` | Admin, Accountant | Payments grouped by payment method (`from`, `to`). |
| `GET` | `/reports/income-by-service` | Admin, Accountant | Revenue grouped by service (`from`, `to`). |
| `GET` | `/reports/outstanding-balances` | Admin, Accountant | Patients with unpaid balances. |
| `GET` | `/reports/expenses-by-category` | Admin, Accountant | Expenses grouped by category (`from`, `to`). |
| `GET` | `/reports/profit-loss` | Admin, Accountant | Total income minus total expenses (`from`, `to`). |
| `GET` | `/reports/daily-cash-summary` | Admin, Accountant | End-of-day cash reconciliation (`date`). |

---

## 10. SMS (`/sms`)

| Method | Path | Roles | Description |
| --- | --- | --- | --- |
| `GET` | `/sms/templates` | Admin, Receptionist | List SMS templates. |
| `POST` | `/sms/templates` | Admin | Create template (`name`, `event_type`, `body`, `is_active`). |
| `PUT` | `/sms/templates/:id` | Admin | Update template. |
| `GET` | `/sms/messages` | Admin, Receptionist, Accountant | Paginated SMS log (`patient_id`, `status`, `event_type`, `from`, `to`, `search`). |
| `POST` | `/sms/messages` | Admin, Receptionist | Send manual SMS (`patient_id?`, `phone`, `body`). Respects patient opt-out. |
| `POST` | `/sms/messages/:id/resend` | Admin, Receptionist | Retry a `failed` SMS message. |
| `GET` | `/sms/automations` | Admin | Get automation toggles (confirmation, reminder, payment reminder, follow-up). |
| `PUT` | `/sms/automations` | Admin | Update automation toggles. |
| `PATCH` | `/patients/:id/sms-opt-out` | Admin, Receptionist | Toggle per-patient SMS opt-out (`{ sms_opt_out: boolean }`). |

---

## 11. Audit Logs (`/audit-logs`)

| Method | Path | Roles | Description |
| --- | --- | --- | --- |
| `GET` | `/audit-logs` | Admin (all), Accountant (financial models only) | Paginated audit entries (`user_id`, `action`, `auditable_type`, `from`, `to`). Returns `old_values` and `new_values`. |

---

## 12. Settings (`/settings`)

| Method | Path | Roles | Description |
| --- | --- | --- | --- |
| `GET` | `/settings` | All authenticated (public clinic info), Admin (full) | Clinic name, address, phone, logo URL, currency (`UGX`), working hours, default appointment duration, invoice footer, reminder timing, discount approval limit. |
| `PUT` | `/settings` | Admin | Update settings. |
| `POST` | `/settings/logo` | Admin | Upload clinic logo (`multipart/form-data`). |
| `POST` | `/mock/reset` | Admin (mock mode only) | Resets localStorage demo database to initial Ugandan seed data. |

---

## 13. Dashboards (`/dashboards`)

| Method | Path | Roles | Description |
| --- | --- | --- | --- |
| `GET` | `/dashboards/admin` | Admin | Today's appointments count, today's revenue, outstanding balances, new patients this month, upcoming appointments grouped by day, recent activity. |
| `GET` | `/dashboards/dentist` | Dentist | Today's queue, next patient, patients waiting, pending treatment plans, upcoming appointments. |
| `GET` | `/dashboards/receptionist` | Receptionist | Today's appointments (with check-in status), checked-in count, awaiting payment count, new patients this week, upcoming appointments grouped by day. |
| `GET` | `/dashboards/accountant` | Accountant | Today's income, this month's income, outstanding balances, recent payments, recent expenses. |

---

## 14. Public booking

The website calls Laravel directly for availability and submissions without staff credentials or cookies. It caches the public site payload server-side for up to one minute between refresh attempts and can refresh sooner through the protected website endpoint. The site content shape is described in the [website field map](design/website/SECTIONS.md).

### GET `/public/availability`

Query: required `service_id` (visible service ID), required `date` (Kampala date in YYYY-MM-DD), and optional `dentist_id` (visible dentist ID, omit for any dentist). The date window is tomorrow through 30 days ahead inclusive. A valid closed day or a day with no free time returns an empty list. Response 200:

```json
{ "slots": ["2026-12-11T08:30:00+03:00", "2026-12-11T09:00:00+03:00"] }
```

Slots are ordered by time. Availability excludes confirmed appointments and applies opening hours, closures and at least two hours' notice. New requests do not reserve a slot. Invalid selections return 422. Limit 60 lookups per IP per minute.

### POST `/public/booking-requests`

| Field | Input |
| --- | --- |
| `service_id`, `preferred_dentist_id` | Visible service ID and optional visible dentist ID. Send null for any dentist. |
| `preferred_starts_at` | Timestamp returned by availability for the chosen service and dentist. |
| `full_name`, `phone`, `email` | Name up to 120 characters, Ugandan phone normalized to +256, and optional email up to 254 characters. |
| `is_returning_patient` | `yes`, `no` or `unsure`. |
| `insurance_provider_id`, `insurance_other` | Optional visible provider ID or other name up to 100 characters. Both null when omitted or No insurance. |
| `reason` | Optional plain text, maximum 300 characters. |
| `consent_given`, `consent_text_version` | Required true and current consent text version. The server records the time of consent. |
| `turnstile_token`, `website`, `form_loaded_at` | Turnstile token, hidden honeypot string, and UTC ISO timestamp set at form mount. |

Success returns 201 with only `{ "reference": "BR-619840254739" }`. Laravel uses opaque twelve-digit references. Patient matching happens through staff routes only. Honeypot submissions receive the same success shape and are discarded. Invalid input, stale availability and failed security checks return 422. Field errors use `{ "message": "...", "errors": { "field": ["..."] } }` for fields the user can correct. Security failures return a generic message. Limits are five submissions per IP per hour and three accepted requests per normalized phone per rolling 24 hours. A rate limit returns 429 with a plain message and `Retry-After` in seconds. Temporary service failures return a plain message without implementation details.

## 15. Staff booking and website content

Staff endpoints use the existing session. Admins and receptionists can process booking requests. Dentists can read requests and accountants receive 403. Website and media administration are Admin-only. The live staff app uses Laravel, and the W3 browser demo remains available through explicit mock mode.

| Method and path | Input and response |
| --- | --- |
| `GET /booking-requests` | Accepts `status`, `date` (preferred Kampala date), `search`, `page` and `per_page`. Returns the usual pagination envelope with booking request rows and `counts` keyed by status and `all`. Counts respect date and search filters. |
| `GET /booking-requests/{id}` | Returns `{data}` with request details, service and insurance labels, and `possible_patients` with ID, number, name and phone for staff phone matches. |
| `POST /booking-requests/{id}/confirm` | Accepts `dentist_id`, `starts_at`, and either `patient_id` or `new_patient` containing first name, surname, date of birth and gender. Contact details come from the request. Uses the clinic's appointment duration and rechecks conflicts. Returns updated request with appointment and patient IDs. |
| `POST /booking-requests/{id}/propose` | Accepts `dentist_id`, `starts_at` and `message`. Stores the proposed time and staff message. Returns `{data}`. |
| `POST /booking-requests/{id}/decline`, `/spam` | Decline accepts `reason` and optional `note`. Spam accepts no fields. Both return `{data}`. |
| `GET /website/settings` | Returns `{data}` with settings and the service, dentist and insurer directories annotated with their website fields. |
| `PUT /website/settings` | Saves one section using `{section, values}`. Sections are `clinic`, `hours`, `hero`, `privacy` and `search_settings`. Returns the current settings. Privacy and consent share a version that increases when either changes. |
| `GET /website/faqs`, `POST /website/faqs`, `PUT /website/faqs/{id}`, `DELETE /website/faqs/{id}` | List or mutate the FAQ collection. A row contains question, answer, visibility and display order. Delete returns 204. |
| `PUT /website/faqs/reorder` | Accepts `{ids: number[]}` containing all FAQ IDs in new order. Returns the reordered collection. |
| `PUT /website/services/{id}`, `PUT /website/dentists/{id}`, `PUT /website/insurance-providers/{id}` | Updates public copy, optional media IDs, visibility and order for an existing linked record. Returns `{data}` with the updated row. |
| `GET /website/media`, `POST /website/media`, `PUT /website/media/{id}`, `DELETE /website/media/{id}` | List media, upload multipart `file` and `alt_text`, edit alt text, or delete. When an upload includes `dentist_id`, it also sets that dentist's photo in the same operation. Media rows include ID, preview URL, dimensions, size and alt text. Delete clears website references to that image and returns 204. |
| `GET /public/site` | Returns the public payload from the [website field map](design/website/SECTIONS.md), including visible and ordered directories and editable media alt text. |
| `GET /public/media/{id}` | Streams a published WebP from the website media library. The URL is included in public content for referenced images. |

Missing resources return 404. Invalid dates, fields or record IDs return 422. Requests already handled and appointments whose times now overlap return 409. Confirmation creates the appointment, links or creates the patient and records the status change in one database transaction. Calendar times include the Kampala offset. The name, phone and address in the public payload use Clinic Settings when those fields have been saved. Existing website contact values provide a fallback if those settings have never been saved. The structured hours editor is in Clinic Settings and uses the existing `hours` section. Successful website content or clinic contact saves trigger an authenticated revalidation call when configured. A timeout or rejected revalidation leaves the content saved.


---

## Dentist Schedules, Shift Templates & Availability (feat-dentist-schedules)

All schedule times are evaluated in the clinic timezone (`Africa/Kampala`, UTC+03:00).

### Shift Templates
- `GET /api/v1/shift-templates` — List shift templates (`Admin`, `Receptionist`, `Dentist`; `Accountant` → `403`).
- `POST /api/v1/shift-templates` — Create a shift template `{ name, start_time: "HH:MM", end_time: "HH:MM" }` (`Admin` only).
- `PUT /api/v1/shift-templates/{template}` — Update a shift template (`Admin` only).
- `DELETE /api/v1/shift-templates/{template}` — Delete a shift template (`Admin` only).

### Dentist Schedules, Roster & Time Off
- `GET /api/v1/schedules/dentists` — List active dentists with `schedule_mode` (`weekly` | `roster`) and `weekly_shifts`. `Dentist` role receives only their own record; `Accountant` → `403`.
- `PUT /api/v1/schedules/dentists/{dentist}/weekly` — Replace weekly shifts `{ schedule_mode?, shifts: [{ weekday: 0..6, start_time: "HH:MM", end_time: "HH:MM" }] }` (`Admin` only). Returns `{ data, affected_appointments }` (future active appointments that now fall outside the dentist's hours; never auto-cancelled).
- `PUT /api/v1/schedules/dentists/{dentist}/mode` — Switch `{ schedule_mode: "weekly" | "roster" }` (`Admin` only). Returns `{ data, affected_appointments }`.
- `GET /api/v1/schedules/roster?from=YYYY-MM-DD&to=YYYY-MM-DD` — List roster entries for date range (`Dentist` scoped to own; `Accountant` → `403`).
- `PUT /api/v1/schedules/roster` — Upsert/clear a roster cell `{ user_id, date, mode: "off"|"template"|"full_day"|"custom", shift_template_id?, custom_start_time?, custom_end_time? }` (`Admin`, `Receptionist`). Returns `{ data, affected_appointments }`.
- `POST /api/v1/schedules/roster/copy-previous-week` — Copy previous 7 days of roster entries for roster-mode dentists into `{ week_start: "YYYY-MM-DD" }` (`Admin`, `Receptionist`). Returns `{ data, affected_appointments }`.
- `GET /api/v1/schedules/time-off` — List time-off entries (`Dentist` scoped to own; `Accountant` → `403`).
- `POST /api/v1/schedules/time-off` — Add time off `{ user_id, starts_at, ends_at, type: "leave"|"sick"|"other", note? }` (`Admin`, `Receptionist`). Returns `201` with `{ data, affected_appointments }`.
- `DELETE /api/v1/schedules/time-off/{timeOff}` — Remove a time-off entry (`Admin`, `Receptionist`).

### Availability, Calendar Overlay & Dashboard Duty Panel
- `GET /api/v1/schedules/availability/check?dentist_id=&starts_at=&ends_at=&exclude_appointment_id=` — Inline pre-check returning `{ available, code: "outside_shift"|"on_time_off"|"during_lunch_break"|"overlap"|null, message, shifts, can_override }`.
- `GET /api/v1/schedules/on-duty?starts_at=&ends_at=&exclude_appointment_id=&include_busy=1` — Active dentists on duty for the chosen interval (used to filter the booking form dentist dropdown).
- `GET /api/v1/schedules/calendar-overlay?from=YYYY-MM-DD&to=YYYY-MM-DD&dentist_id=` — Per-dentist daily shift windows and time-off intervals for calendar week/day view shading.
- `GET /api/v1/schedules/on-duty-today` — Today's shift summary and status (`on_duty_now`, `lunch_break`, `later_today`, `off`, `on_leave`) for Admin & Receptionist dashboards (also embedded as `dentists_on_duty_today` in `/dashboards/admin` and `/dashboards/receptionist`).

### Appointment & Booking-Request Override Rules
- `POST /api/v1/appointments`, `PUT /api/v1/appointments/{appointment}`, and `POST /api/v1/booking-requests/{booking}/confirm` validate against `DentistAvailabilityService`:
  - Blocked with `422` `{ code: "outside_shift" | "on_time_off" | "during_lunch_break", message, errors: { starts_at: [...] }, can_override }` when outside a shift, during lunch, or overlapping time off.
  - Optional `{ override_shift: true, override_reason: "..." }` allowed for `Admin`, or for `Receptionist` only when Clinic Settings `allow_receptionist_override` is `true` (default `false`). Missing reason returns `422` `code: "override_reason_required"`. Overrides store `override_reason` + `overridden_by` on the appointment and write an `audit_logs` record with `action = "schedule_override"`.
- `GET /api/v1/public/availability` delegates to `DentistAvailabilityService` so single-dentist and `"Any dentist"` (union across dentists on duty) slots respect shifts, lunch break, and time off.

### Clinic Lunch Break Settings & Enforcement
- `GET /api/v1/settings` returns `lunch_break_enabled` (boolean, default `true`), `lunch_break_start` (`"13:00"`), `lunch_break_end` (`"14:00"`), plus `lunch_affected_appointments` (future active appointments overlapping the current lunch break; never auto-cancelled).
- `PUT /api/v1/settings` (Admin only) validates `lunch_break_end > lunch_break_start` and that both fall within the clinic's open working hours; returns `{ data, affected_appointments }`.
- `DentistAvailabilityService::checkAvailability()` blocks any interval overlapping the configured lunch break on open days whose working hours include that window with `422` `code: "during_lunch_break"` (`"The clinic is closed for lunch from 13:00 to 14:00. Please choose another time."`). Ending at lunch start or starting at lunch end is allowed. Admin override (with required reason + `schedule_override` audit log) and `allow_receptionist_override` work identically to shift overrides.

---

## Patient Summary, Breakdown, Filters & Data Quality (`feat-patients-summary`)

- `GET /api/v1/patients/summary` — Role-scoped patient summary tiles and breakdown computed via DB aggregate queries and cached for 60 seconds per role (month boundaries use `Africa/Kampala`):
  - **Admin & Receptionist:** `tiles` (`total_patients`, `registered_this_month`, `registered_last_month`, `with_outstanding_balance`, `outstanding_balance_total`, `recall_months`, `due_for_recall`, `no_upcoming_appointment`, `insured_count`, `self_pay_count`) and `breakdown` (`age_groups`, `gender`, `insurance` [top 5 + Other + Self-pay], `registration_source`).
  - **Dentist:** `total_patients`, `registered_this_month`, `registered_last_month`, `recall_months`, `due_for_recall`, `no_upcoming_appointment`, and `breakdown` (`age_groups`, `gender`, `registration_source`) only — no balance or insurance fields.
  - **Accountant:** `total_patients`, `registered_this_month`, `registered_last_month`, `with_outstanding_balance`, `outstanding_balance_total`, `insured_count`, `self_pay_count`, and `breakdown` (`insurance`) only — no recall, upcoming, age, gender, or registration source fields.
- `GET /api/v1/patients` — Supports consistent summary-matching filters: `balance=gt0|outstanding|clear`, `recall=due`, `upcoming=none`, `insurance=insured|self_pay`, `registered=this_month`, `last_visit=30d|6m`. Clicking any summary tile filters the table to the exact count shown.
- `POST /api/v1/patients` & `PUT /api/v1/patients/{patient}` — Accept `registration_source` (`walk_in|website|other`, default `walk_in`) and normalize valid Ugandan phone numbers (`07xx`, `2567xx`, `+256 7xx`) to canonical `+256XXXXXXXXX`. Confirmed website booking requests set `registration_source = "website"` automatically.
- `POST /api/v1/patients/check-duplicate` — Detects exact name/phone matches as well as `"Same phone number and similar name"`.
- `GET /api/v1/patients/data-quality` (`Admin` only, `403` for other roles) & `php artisan patients:data-quality` — Read-only listing of existing patients with invalid Ugandan phone numbers or possible duplicates.
- `GET /api/v1/settings` & `PUT /api/v1/settings` — Include `recall_months` (integer `1–60`, default `6`).


---

## Patient Insights Charts & Compact Filters (`feat-patients-insights`)

- `GET /api/v1/patients/insights?range=30d|3m|12m|all&granularity=weekly|monthly` — Role-scoped patient insights computed purely via DB aggregate queries (fixed `+03:00` `DATE_ADD` Kampala offset, no `CONVERT_TZ`), zero-filled, and cached for 60s per role + params:
  - **Roles:** `Admin`, `Receptionist`, and `Dentist` → `200 OK`; `Accountant` → `403 Forbidden`.
  - **Validation:** Invalid `range` or `granularity` → `422 Unprocessable Entity`.
  - **Range / Granularity rules:** `30d` → weekly (Monday start); `3m` → weekly (default) or monthly; `12m` → monthly (12 months); `all` → monthly (capped at last 36 months).
  - **Response:** `{ range, granularity, range_start, range_end, new_patients: { series, previous_period_count, total_in_range }, registration_source: { series (last 6 periods), totals, percentages }, age_distribution (snapshot: 0-12, 13-17, 18-59, 60+, not_recorded), gender (snapshot: female, male, not_recorded, total) }`.
- `GET /api/v1/patients` — Additional "View list" filters matching the insights charts: `registered_from=YYYY-MM-DD`, `registered_to=YYYY-MM-DD`, `registration_source=walk_in|website|other`, `age_group=0-12|13-17|18-59|60+|not_recorded`, `gender=female|male|not_recorded`.


---

## Admin Dashboard Analytics (`feat-dashboard-analytics`)

- `GET /api/v1/dashboard/analytics?range=this_month|last_month|3m|12m` — **Admin only** (`403 Forbidden` for Receptionist, Dentist, Accountant; `422` for invalid `range`). Computed purely via DB aggregate queries (fixed `+03:00` Kampala `DATE_ADD` offset, no `CONVERT_TZ`) and cached 60 seconds per range:
  - `revenue_expenses`: Always the last 6 calendar months including current month (`series: [{ period_start, label, revenue, expenses }]`, `current_month_revenue`, `current_month_expenses`, `current_month_net`, `from`, `to`). Revenue = non-reversed payments by `paid_at` (excluding void invoices); expenses = non-deleted expenses by `expense_date`; integer UGX.
  - `appointment_outcomes`: Follows `range` (`this_month`/`last_month`/`3m` → Monday-starting weekly points; `12m` → monthly points; zero-filled). Counts `completed`, `cancelled`, `no_show` by `starts_at` (excludes `scheduled`, `confirmed`, `checked_in`, `in_progress`). Returns `series`, `totals`, and `no_show_rate` (1 decimal, `null` when denominator is 0).
  - `revenue_by_service`: Follows `range`. Top 6 services by billed amount (`invoice_items.line_total` less proportional invoice discount for non-void, non-draft invoices by `issued_at`), integer UGX.
  - `insurance_mix`: Current patients snapshot reusing `PatientSummaryService::insuranceMix(4)` (`total_patients`, `insured_count`, `self_pay_count`, `insured_pct`, `insurers` [top 4 + Other + Self-pay]).

---

## Visit Spine & Walk-In Queue (`feat-visit-spine`)

Visit statuses: `waiting_for_doctor`, `with_doctor`, `ready_for_billing`, `awaiting_payment`, `awaiting_medicine`, `completed`, `left_without_being_seen`, `cancelled`.

`VisitStateMachine` enforces all allowed transitions and syncs linked appointment statuses (`checked_in`, `in_progress`, `completed`, `cancelled`, or restored to `scheduled`/`confirmed`). Direct `PATCH /appointments/:id/status` rejects `checked_in`, `in_progress`, and `completed` with `409 Conflict`.

### Changed Endpoints
- `PATCH /appointments/:id/status` — only allows `scheduled`, `confirmed`, `cancelled`, `no_show` (`409` for visit-owned statuses or when current status is `completed`).
- `POST /patients/:id/visits` — returns `409` for Dentist/Receptionist (`"Visits start from check-in."`) and `403` for Accountant. Admin-only historical backfill requires `reason` (min 3 chars).
- `PUT /visits/:id` — clinical fields editable only while `status === 'with_doctor'` (assigned Dentist or Admin). Outside `with_doctor`, returns `409` for Dentist and `403` for Receptionist; Admin may edit with required `edit_reason` (audited as `visit_clinical_admin_edit`).
- `GET /settings` & `PUT /settings` — adds `walk_in_cutoff_minutes` (integer `0–60`, default `0`, Admin editable).
- `GET /schedules/on-duty-today` & dashboards `dentists_on_duty_today` — `status === 'on_duty_now'` uses the shared point-in-time `DentistAvailabilityService::checkOnDutyAt()` rule (inside clinic opening hours & shift, outside lunch & time off; half-open `[start, end)`).

### New Endpoints
| Method | Path | Roles | Description |
| --- | --- | --- | --- |
| `POST` | `/appointments/:id/check-in` | Admin, Receptionist | Checks in a `scheduled`/`confirmed` appointment for today (`Africa/Kampala`). Creates one `waiting_for_doctor` visit (`201`), idempotent (`200`) for active visits, `409` if visit is `left_without_being_seen` or appointment is cancelled/no-show, `422` if not today. |
| `GET` | `/visits/queue` | Admin, Receptionist, Dentist (`403` Accountant) | Query: `date` (`today` or `YYYY-MM-DD`), `status`. Dentist receives own `waiting_for_doctor` (ordered by `checked_in_at ASC`) then `with_doctor`. Admin/Receptionist receive all day visits, `meta.counts`, `meta.walk_in_cutoff_minutes`, `meta.clinic_status_message`, and `meta.on_duty_dentists[]` (`id`, `name`, `waiting_count`, `minutes_remaining`, `boundary_at`, `boundary_label`, `walk_in_allowed`, `walk_in_blocked_reason`). |
| `POST` | `/visits/walk-in` | Admin, Receptionist | Body: `patient_id`, `dentist_id`, `reason?`, `override_shift?`, `override_reason?`. Point-in-time on-duty check (overlaps allowed; lunch/after closing/off-shift/time off blocked with `422`). Rejects with `422` (`code: 'walk_in_cutoff'`) when remaining minutes `< walk_in_cutoff_minutes`. Appointment `starts_at = now` (Kampala wall time), `ends_at = min(now + default_appointment_minutes, shift_end, lunch_start if later today, clinic_close)`. |
| `POST` | `/visits/:id/start` | Assigned Dentist, Admin | Transitions `waiting_for_doctor` → `with_doctor` (`started_at` set, linked appointment → `in_progress`). |
| `POST` | `/visits/:id/send-to-billing` | Assigned Dentist, Admin | Transitions `with_doctor` → `ready_for_billing` (`sent_to_billing_at` set, linked appointment → `completed`, notes locked). |
| `POST` | `/visits/:id/leave` | Admin, Receptionist | Body: `reason` (required, min 2 chars). Transitions `waiting_for_doctor` → `left_without_being_seen` (`left_at` set, linked appointment → `cancelled` with note). |
| `POST` | `/visits/:id/undo-check-in` | Admin, Receptionist | Body: `reason` (required, min 2 chars). Transitions `waiting_for_doctor` → `cancelled` (restores linked appointment to `previous_appointment_status`). |
| `POST` | `/visits/:id/reassign` | Admin, Receptionist | Body: `dentist_id`. Only while `waiting_for_doctor` (`409` otherwise). Validates target dentist with point-in-time `checkOnDutyAt()` (`422` if off duty). Audited as `visit_reassigned`. |

### End-of-Day Command
- `php artisan clinic:close-unseen-visits [--force]` (scheduled every 15 min in `Africa/Kampala`): closes `awaiting_consultation_fee` and `waiting_for_doctor` visits 30 minutes after clinic closing time as `left_without_being_seen` (`reason = "Not seen by closing time"`), applying the consultation invoice void/review rules. Never closes `with_doctor` visits; logs an Admin warning instead.

---

## Consultation Fee Gate (`feat-consultation-gate`)

Adds status `awaiting_consultation_fee` to `VisitStateMachine` before `waiting_for_doctor`. All new timestamps (`consultation_cleared_at`, `decided_at`, `review_resolved_at`) are stored in UTC and returned in `Africa/Kampala` (`+03:00`).

### Settings & Insurance Provider Fields
- `GET /settings` & `PUT /settings` (Admin only to edit): adds `consultation_fee_required` (boolean, default `true`), `consultation_service_id` (nullable service ID, default `CONS-01`), plus read-only metadata `consultation_fee_amount`, `consultation_service_name`, `consultation_service_code`.
- `GET /insurance-providers`, `POST /insurance-providers`, `PUT /insurance-providers/:id`: adds `covers_consultation` (boolean, default `true`).
- `GET /patients/:id/insurances`: adds `provider_is_active` and `covers_consultation` booleans.

### Changed Endpoints & Guards
- `POST /appointments/:id/check-in` & `POST /visits/walk-in`: when `consultation_fee_required = true`, atomically creates a single-line `consultation` invoice (`invoice_type = 'consultation'`, due today Kampala, price copied from the consultation service) and starts the visit in `awaiting_consultation_fee` (full transaction rollback on failure). If the same patient has a same-day `left_without_being_seen` visit with a fully paid, uncredited consultation invoice, attaches that invoice (`consultation_cleared_via = 'credit'`), starts in `waiting_for_doctor`, and resolves the earlier visit's review flag.
- `POST /visits/:id/start`: blocked with `409` if `status !== 'waiting_for_doctor'` or (defence in depth) `consultation_required && consultation_cleared_at === null` (`"The consultation fee has not been cleared."`).
- `POST /visits/:id/leave`: allowed from `awaiting_consultation_fee` and `waiting_for_doctor`. Unpaid consultation invoice is auto-voided (`"Left before being seen"`). Paid consultation invoice stays `paid` (`balance = 0`, out of outstanding balances) and flags `needs_admin_review = true`.
- `POST /visits/:id/undo-check-in`: allowed from `awaiting_consultation_fee` and `waiting_for_doctor`. Auto-voids unpaid consultation invoice; returns `409` if payments exist (`"A payment was recorded. Mark the patient as left, or ask an Admin to reverse the payment."`).
- `POST /visits/:id/reassign`: allowed from `awaiting_consultation_fee` and `waiting_for_doctor`.
- `POST /invoices`: rejects discounts on `invoice_type = 'consultation'` (`422`, all roles); blocks manual invoice containing the consultation service when the patient has an open visit with a non-void consultation invoice (`409` naming that invoice number).
- `POST /invoices/:id/payments`: on a `consultation` invoice reaching `balance === 0` while visit is `awaiting_consultation_fee`, clears the visit (`consultation_cleared_via = 'payment'`) and moves it to `waiting_for_doctor` inside the same DB transaction.
- `POST /payments/:id/reverse`: on a `consultation` invoice, moves `waiting_for_doctor` visit back to `awaiting_consultation_fee` if balance becomes positive; rejects with `409` if visit is already `with_doctor` or beyond; on a `left_without_being_seen` visit, auto-voids the invoice when `amount_paid` reaches `0` and resolves `needs_admin_review`.
- `PATCH /treatment-plan-items/:id/complete`: requires an active `with_doctor` visit for the patient (assigned Dentist or Admin) and attaches `visit_id` automatically (`409 "Start the visit first."` otherwise). Admin may pass `historical_reason` (min 3 chars, audited) to record historical work.
- `GET /visits/queue`: includes `awaiting_consultation_fee` in Dentist (`"My queue"`), Receptionist, and Admin queues; `VisitResource` includes `consultation_required`, `consultation_invoice_id`, `consultation_invoice_number`, `consultation_invoice_status`, `consultation_fee_amount`, `consultation_amount_paid`, `consultation_balance`, `consultation_cleared_via`, `consultation_cleared_at`, `consultation_cleared_by_name`, `credited_from_visit_id`, `needs_admin_review`, `review_note`, `pending_waiver_request`; `meta` adds `needs_review_count` and `pending_waiver_count` for Admin.

### New Endpoints
| Method | Path | Roles | Description |
| --- | --- | --- | --- |
| `POST` | `/visits/:id/consultation/insurance-clear` | Admin, Receptionist | Body: `patient_insurance_id`. Validates active patient insurance + active provider with `covers_consultation = true` and zero payments; sets `insurance_amount = fee`, `total = 0`, `status = 'paid'`, clears via `'insurance'`, moves visit to `waiting_for_doctor`. Audited as `insured_clearance` + `consultation_cleared`. |
| `POST` | `/visits/:id/consultation/waive` | Admin (`403` others) | Body: `reason` (min 5 chars). Requires `awaiting_consultation_fee` and zero payments (`409` otherwise). Voids consultation invoice (`"Waived by Admin: <reason>"`), clears via `'waiver'`, moves visit to `waiting_for_doctor`. Audited as `consultation_waived` + `consultation_cleared`. |
| `POST` | `/visits/:id/consultation/waiver-request` | Admin, Receptionist, Dentist (`403` Accountant) | Body: `reason` (min 3 chars). Creates a `pending` waiver request (max 1 pending per visit, `409` duplicate). Dispatches `App\Events\WaiverRequested` event hook. Audited as `waiver_requested`. |
| `GET` | `/waiver-requests` | Admin (`403` others) | Query: `status=pending\|approved\|rejected`. Returns waiver requests + `meta.count`, `meta.pending_count`. |
| `POST` | `/waiver-requests/:id/approve` | Admin (`403` others) | Body: `note?`. Approves request and waives consultation fee atomically. Audited as `waiver_approved`. |
| `POST` | `/waiver-requests/:id/reject` | Admin (`403` others) | Body: `note` (required). Rejects request and leaves visit in `awaiting_consultation_fee`. Audited as `waiver_rejected`. |
| `GET` | `/visits/needing-review` | Admin (`403` others) | Lists unresolved paid-but-left visits with patient, receipt number, `payment_id`, `amount_paid`, `date`, `review_note`. |
| `POST` | `/visits/:id/resolve-review` | Admin (`403` others) | Body: `note` (required, min 3 chars). Marks `needs_admin_review = false` and appends resolution note. Audited as `visit_review_resolved`. |
| `GET` | `/reports/consultation-exceptions` | Admin, Accountant (`403` others) | Query: `from`, `to` (Kampala dates). Lists insurance clearances and Admin waivers with `rows[]` and `totals` (`insurance_count`, `insurance_total`, `waiver_count`, `waiver_total`, `total_count`, `total_amount`). Reconciles with audit log. |

---

## Doctor Workspace (`feat-doctor-workspace`)

Single-screen clinical workspace for `with_doctor` visits: performed clinical services, prescription & clinic-supplied medicines, treatment-plan integration, A5 prescription PDF, and services/medicines price list updates. All new timestamps (`printed_at`, `handed_over_at`) are stored in UTC and formatted in `Africa/Kampala` (`+03:00`).

### Price List & Public Website Rules
- `services` table adds `item_type` (`'service' | 'medicine' | 'consultation'`, default `'service'`), `strength` (nullable), `unit` (nullable), and `out_of_stock` (boolean, default `false`).
- `GET /services`: supports `?item_type=service|medicine|consultation` and `?for_workspace=1`. Default `GET /services` continues hiding `default_price` from Dentist for backward compatibility; passing `for_workspace=1` or `item_type` returns `default_price` so the Doctor Workspace pickers can show live UGX totals.
- `POST /services` & `PUT /services/:id` (Admin, Accountant): accept `item_type`, `strength`, `unit`, `out_of_stock`. Non-service items (`medicine`, `consultation`) are always forced to `show_on_website = false` and excluded from `GET /public/site`, `GET /public/availability`, and `PUT /website/services/:id` (`422`).
- `PATCH /services/:id/out-of-stock` (Admin, Accountant, Receptionist; `403` Dentist): body `{ out_of_stock: boolean }`. Audited as `service_stock_updated`.

### Changed Visit & Treatment Plan Endpoints
- `GET /visits/:id` & `GET /patients/:id/visits`: include `services[]` (`VisitServiceLine`), `prescription` (`PrescriptionRecord | null`), and `workspace_summary` (`services_count`, `services_total`, `medicines_count`, `clinic_medicines_count`, `medicines_total`, `estimated_total`).
- `POST /visits/:id/send-to-billing`: requires non-empty `diagnosis` (`422`); if 0 performed services AND 0 prescription items, requires `{ confirm_empty: true }` (`422` with `code: 'confirm_empty_required'`); returns `data` plus `summary`. After sending, performed services and prescription lines lock; Admin edits require `edit_reason` (min 3 chars, audited).
- `PATCH /treatment-plan-items/:id/complete`: atomically creates/ensures a linked `visit_services` row on the active `with_doctor` visit (idempotent, copying the price from the service catalog).
- `PATCH /treatment-plan-items/:id/cancel`: while the linked visit is still `with_doctor`, removes the unbilled linked `visit_services` row (clearing `treatment_plan_item_id` prior to soft-delete so the plan item can be re-completed if needed).

### New Doctor Workspace Endpoints
| Method | Path | Roles | Description |
| --- | --- | --- | --- |
| `GET` | `/visits/:id/services` | Admin, Receptionist, assigned Dentist (`403` Accountant / other Dentist) | Returns performed clinical services (`data[]`) and `summary`. |
| `POST` | `/visits/:id/services` | Assigned Dentist, Admin (`403` Receptionist / Accountant) | Body: `service_id` (must be active `item_type = 'service'`), `quantity` (int >= 1), `tooth_number?` (FDI 11–48 / 51–85), `edit_reason?` (Admin only if locked). Price is copied from `services.default_price` and never client-editable. |
| `POST` | `/visits/:id/services/from-plan-item` | Assigned Dentist, Admin | Body: `treatment_plan_item_id`, `edit_reason?`. Marks the planned treatment item completed on this visit and idempotently records its `visit_services` line. |
| `PUT` | `/visits/:id/services/:visitServiceId` | Assigned Dentist, Admin | Body: `quantity?`, `tooth_number?` (FDI), `edit_reason?`. Rejects billed lines (`409`). |
| `DELETE` | `/visits/:id/services/:visitServiceId` | Assigned Dentist, Admin | Query: `edit_reason?`. Soft-deletes an unbilled performed service (nulls `treatment_plan_item_id` first). Rejects billed lines (`409`). |
| `GET` | `/visits/:id/prescription` | Admin, Receptionist, assigned Dentist (`403` Accountant / other Dentist) | Returns visit prescription (with `items[]`) and `summary`. |
| `PUT` | `/visits/:id/prescription` | Assigned Dentist, Admin | Body: `notes`, `edit_reason?`. Creates or updates prescription notes. |
| `POST` | `/visits/:id/prescription/items` | Assigned Dentist, Admin | Body: `service_id?` (active `item_type = 'medicine'`), OR free-text `medicine_name` (forces `supplied_by_clinic = false`, `unit_price = 0`), `strength?`, `unit?`, `dose`, `frequency`, `duration_days?`, `quantity`, `instructions?`, `supplied_by_clinic?` (defaults off when `out_of_stock = true`), `acknowledge_allergy?`, `edit_reason?`. Returns `allergy_warning` + `out_of_stock_warning`; logs `prescription_allergy_acknowledged` when confirmed. |
| `PUT` | `/visits/:id/prescription/items/:itemId` | Assigned Dentist, Admin | Updates regimen/quantity/supply toggle on unbilled prescription items (free-text stays `supplied_by_clinic = false`, `unit_price = 0`). |
| `DELETE` | `/visits/:id/prescription/items/:itemId` | Assigned Dentist, Admin | Removes an unbilled prescription item. |
| `GET` | `/prescriptions/:id/pdf` | Admin, Receptionist, assigned Dentist (`403` Accountant / other Dentist) | Streams A5 `application/pdf` prescription (clinic logo/header, patient name/number/age, date in `Africa/Kampala`, structured table with supply labels, notes, dentist name & signature line). Sets `printed_at` (UTC) and audits `prescription_printed`. |

---

## Visit Billing, Payment, Handover & Front-Desk Queue (`feat-visit-billing`)

Completes the visit lifecycle (`ready_for_billing -> awaiting_payment -> awaiting_medicine -> completed`) and fixes partial-payment abandoned consultation invoices. All new timestamps (`billing_issued_at`, `handed_over_at`, `completed_at`) are stored in UTC and formatted in `Africa/Kampala` (`+03:00`).

### Invoice Status & Filters
- Added terminal invoice status **`abandoned`** (UI label `"Closed: patient left"`, neutral badge) for consultation invoices where a patient left after a partial payment (`balance = 0`, `amount_paid` & `total` preserved). Excluded from billed revenue by service, outstanding balances, and `status=paid`; real cash collected remains in cash/payment reports.
- `GET /invoices`: adds `?invoice_type=general|consultation|treatment` filter alongside `?status=issued|partially_paid|paid|abandoned|void`.
- `POST /invoices` (manual): requires `visit_id` if `invoice_type = 'treatment'`; returns `409 "Bill this through the visit."` if selected plan items or `visit_id` belong to an in-flight visit (`ready_for_billing` or beyond).
- `POST /invoices/:id/payments`: when a `treatment` invoice reaches `balance = 0`, automatically advances `awaiting_payment -> awaiting_medicine` (if clinic medicines pending) or `completed` inside the same DB transaction.
- `POST /payments/:id/reverse`: on `abandoned` consultation invoices, keeps `abandoned` while `amount_paid > 0` and auto-voids when `amount_paid = 0`; on `treatment` invoices, returns `awaiting_medicine -> awaiting_payment` if 0 items handed over, or returns `409` if any medicine was handed over or visit is `completed`.
- `POST /invoices/:id/void`: clears `billed_invoice_id` on `visit_services`, `prescription_items`, and `treatment_plan_items`; if a `treatment` invoice is voided while visit is `awaiting_payment`, moves visit back to `ready_for_billing`.

### Revenue by Service Grouping (`GET /reports/income-by-service`, `GET /reports/profit-loss`, `GET /dashboard/analytics`)
- Excludes `void`, `draft`, and `abandoned` invoices.
- Groups consultation invoice/service lines as **`Consultation`**, clinic medicine lines (`services.item_type = 'medicine'`) as **`Medicines`**, and clinical services individually by service name (net of proportional invoice discounts).

### New Endpoints
| Method | Path | Roles | Description |
| --- | --- | --- | --- |
| `GET` | `/visits/:id/bill` | Receptionist, Admin (`403` Accountant, Dentist) | Returns bill preview (when `ready_for_billing`) or issued treatment invoice + consultation summary + combined visit totals + patient active insurances + `discount_approval_limit` + clinic medicines. Never includes diagnosis or clinical notes. |
| `POST` | `/visits/:id/billing/issue` | Receptionist, Admin (`403` others) | Body: `discount_amount?`, `discount_reason?`, `insurance_amount?`, `insurance_provider_name?`, `due_date?`, `no_charge_note?`. Atomic with row locks (`409` duplicate). Reuses `InvoiceService`, marks `visit_services`, `prescription_items`, and linked `treatment_plan_items` billed, and advances visit status. Supports 0-line no-charge completion. |
| `POST` | `/visits/:id/return-to-doctor` | Receptionist, Admin (`403` others) | Body: `reason` (min 3 chars). Moves `ready_for_billing -> with_doctor` (blocked `409` after treatment invoice issued), increments `returned_to_doctor_count`, unlocks clinical editing, audited. |
| `POST` | `/visits/:id/close-with-balance` | Admin (`403` others) | Body: `reason` (min 3 chars). Marks `awaiting_payment` or `awaiting_medicine` visit `completed` with `closed_with_balance = true`, keeping the treatment invoice open in outstanding balances. Audited. |
| `GET` | `/visits/:id/medicines` | Receptionist, Admin (`403` others) | Returns clinic-supplied prescription items with `collection_status` (`pending \| handed_over \| not_collected`), `handed_over_at`, `not_collected_reason`, and early-release metadata. |
| `POST` | `/visits/:id/medicines/hand-over` | Receptionist, Admin (`403` others) | Body: `item_ids?: int[]` or `all: true`. Allowed in `awaiting_medicine`, or `awaiting_payment` with Admin early release (`409 "The bill has not been paid."` otherwise). Idempotent per item; auto-completes visit when last pending item is handled and balance is `0`. |
| `POST` | `/prescription-items/:id/not-collected` | Receptionist, Admin (`403` others) | Body: `reason` (min 3 chars). Marks clinic-supplied item `not_collected` (counts as handled; no auto-refund). Auto-completes if last pending item and balance is `0`. |
| `POST` | `/visits/:id/medicines/release-early` | Admin (`403` others) | Body: `reason` (min 3 chars). Unlocks medicine handover while visit is `awaiting_payment`. Audited. |
| `GET` | `/visits/:id/statement-pdf` | Receptionist, Admin, Accountant (`403` Dentist) | Query: `format=a4\|narrow`. Streams combined Visit Statement PDF (consultation + treatment lines, discounts, insurance, all payments with receipt numbers, final balance). Zero clinical data. |
| `GET` | `/visits/needs-attention` | Admin (`403` others) | Returns `stale_open` (>24h non-terminal visits), `needing_review` (paid-but-left), and `closed_with_balance` (still owing) lists plus `total_count`. |

---

## Insurance Foundation (Phase: `feat-insurance-foundation`)

| Method | Endpoint | Roles | Notes |
| --- | --- | --- | --- |
| `GET` | `/insurance-providers` | Admin, Receptionist, Accountant (`403` Dentist) | Supports optional `?is_active=true\|false`. Returns extended coverage & claims metadata (`default_copay_percent`, `covers_consultation`, `covers_medicines`, `claim_submission_method`, `claim_email`, `portal_url`, `payment_terms_days` [optional], `claim_notes`, `service_rules_count`). No per-insurer signed-form switch (clinic-level rule in next task). |
| `POST` | `/insurance-providers` | Admin, Accountant (`403` others) | Creates provider; clears `PatientSummaryService` & `DashboardAnalyticsService` caches and revalidates public website. |
| `PUT` | `/insurance-providers/{provider}` | Admin, Accountant (`403` others) | Updates provider fields (`default_copay_percent` 0–100, optional `payment_terms_days` 0–365, `claim_email` email, `portal_url` URL, `is_active`, etc.); clears caches and revalidates public site ONLY if a public field (`name`, `is_active`, `logo_media_id`, `show_on_website`, `website_order`) changed. |
| `GET` | `/insurance-providers/{provider}/service-rules` | Admin, Accountant, Receptionist (`403` Dentist) | Lists service and category rules for the provider (`coverage`: `covered\|excluded`, `notes`). |
| `POST` | `/insurance-providers/{provider}/service-rules` | Admin, Accountant (`403` others) | Adds rule with exactly one of `service_id` or `category` (`422` if both or neither, `409` if duplicate). `coverage`: `covered\|excluded`, `notes?`. |
| `PUT` | `/insurance-providers/{provider}/service-rules/{rule}` | Admin, Accountant (`403` others) | Updates an insurer service rule (`409` on duplicate target). |
| `DELETE` | `/insurance-providers/{provider}/service-rules/{rule}` | Admin, Accountant (`403` others) | Deletes a service rule (`204`). |
| `GET` | `/insurance-providers/{provider}/service-rules/resolve?service_id=` | Admin, Accountant, Receptionist (`403` Dentist) | Resolves coverage only (`covered\|excluded`, `source`, `rule_id`, `notes`) via `RuleResolver` precedence: specific `service` → `category` → `default` (`covered`). |
| `GET` / `PUT` | `/settings` | `GET` all authenticated; `PUT` Admin (`403` others) | Adds `patient_adult_age` (integer `16–21`, default `18`) to decide when a guardian signature is required in the next task (no form logic yet). |
| `GET` | `/patients/{patient}/insurances` | Admin, Receptionist, Accountant (`403` Dentist) | Lists policies with policyholder fields, validity dates, verification state, and computed `eligibility` (`{ eligible, reason, message }` evaluated in `Africa/Kampala`). |
| `POST` | `/patients/{patient}/insurances` | Admin, Receptionist, Accountant (`403` Dentist) | Requires non-empty `member_number` (`422`) and active provider (`422`); enforces one active policy per patient & provider (`409`). Starts `verification_status: "unverified"`. Clears caches. |
| `PUT` | `/patients/{patient}/insurances/{insurance}` | Admin, Receptionist, Accountant (`403` Dentist) | Updates policy or deactivates via `is_active: false` (optional `reason`, audited). Editing `insurance_provider_id`, `member_number`, `valid_from`, `valid_to`, or relationship/principal fields on a verified policy resets `verification_status` to `unverified` (audited). Clears caches. |
| `POST` | `/patients/{patient}/insurances/{insurance}/verify` | Admin, Receptionist, Accountant (`403` Dentist) | Body: `{ note }` (min 5 chars). Requires active policy, active provider, and non-empty `member_number` (`422`). Sets `verification_status = "verified"`, `verified_by`, `verified_at` (UTC), audited (`insurance_verified`). Clears caches. |
| `POST` | `/patients/{patient}/insurances/{insurance}/reject-verification` | Admin, Receptionist, Accountant (`403` Dentist) | Body: `{ note }` (required). Sets `verification_status = "rejected"`, audited (`insurance_verification_rejected`). Clears caches. |
| `POST` | `/visits/{visit}/consultation/insurance-clear` | Admin, Receptionist (`403` others) | Now requires an **eligible** policy (`is_active`, active provider, `covers_consultation`, `verified`, non-empty `member_number`, within `valid_from`/`valid_to` in Kampala). Stores `insurance_provider_id` & `patient_insurance_id` on the consultation invoice. |
| `POST` | `/visits/{visit}/consultation/revert-clearance` | Admin, Receptionist (`403` others) | Body: `{ reason }` (min 3 chars). Only for visits in `waiting_for_doctor` cleared via `insurance` (`409` otherwise). Resets consultation invoice to unpaid (`issued`, `insurance_amount = 0`, `total = subtotal`), moves visit back to `awaiting_consultation_fee`, clears clearance metadata, and writes `consultation_clearance_reverted` audit log. |
| `POST` | `/invoices` & `POST` `/visits/{visit}/billing/issue` | Existing billing roles | When `insurance_amount > 0`, requires `insurance_provider_id` or `insurance_provider_name` (`422` otherwise). Stores optional `insurance_provider_id` & `patient_insurance_id`. |
| `GET` | `/patients`, `/patients/{id}`, `/visits/queue`, `/visits/{id}` | Existing roles | Expose read-only `insurance_summary: { provider_name, verified } \| null` (safe for Dentist — zero member numbers). `GET /patients/{id}` also exposes `reported_online_insurance` (Admin, Receptionist, Accountant) when confirmed from a website booking that reported an insurer not yet added. |

---

## Insurance Coverage Engine & Visit Forms (`feat-insurance-coverage`)

Single backend `CoverageCalculator` (whole-shilling integer UGX math; `insurer_amount = floor(line_total * (100 - copay_percent) / 100)`, `patient_amount = line_total - insurer_amount`, discount applied strictly to patient share and capped at `subtotal - insurer_total`) plus immutable `invoice_insurance` snapshots and printable/signable `InsuranceVisitForm` (`IVF-000001`). Invoice `total` and `balance` remain the **patient's share**. No pre-authorization, no biometric/fingerprint fields.

| Method | Endpoint | Roles | Notes |
| --- | --- | --- | --- |
| `POST` | `/visits/{visit}/billing/preview-coverage` | Receptionist, Admin (`403` others) | Body: `{ patient_insurance_id \| null, discount_amount? }`. Computes line-by-line coverage split without saving. |
| `POST` | `/visits/{visit}/billing/issue` | Receptionist, Admin (`403` others) | Now takes `apply_insurance` (bool), `patient_insurance_id`, `card_seen?`, `self_pay_reason?` (required when switching insurance off for an eligible patient, audited), or Admin-only `insurance_mode: "manual"` + `manual_reason` + `insurance_amount` (audited; `403` for Receptionist). Writes `invoice_items.{coverage_status, insurer_amount, patient_amount}` and `invoice_insurance` snapshot atomically. |
| `POST` | `/visits/{visit}/consultation/preview-coverage` | Receptionist, Admin (`403` others) | Body: `{ patient_insurance_id }`. Returns computed consultation split (`insurer_total`, `patient_total`, `copay_percent`, `consultation_covered`). |
| `POST` | `/visits/{visit}/consultation/insurance-clear` | Receptionist, Admin (`403` others) | Now requires `{ patient_insurance_id, card_seen: true }`. Excluded consultation returns `422`. If co-pay is `0`, clears immediately (`cleared_via: "insurance"`); if co-pay `> 0`, applies split + snapshot, keeps `awaiting_consultation_fee`, and clears via `"payment"` with `consultation_cleared_note = "Insurance co-pay"` when co-pay is paid. |
| `POST` | `/visits/{visit}/consultation/remove-insurance` | Receptionist, Admin (`403` others) | Body: `{ reason }` (min 3 chars). Allowed only while `awaiting_consultation_fee` with zero payments (`409` otherwise). Restores full fee, deletes `invoice_insurance`, clears `visit.patient_insurance_id` / `insurance_card_seen_*`, audited. |
| `POST` | `/invoices/preview-coverage` | Admin, Receptionist, Accountant (`403` Dentist) | Body: `{ patient_id, patient_insurance_id \| null, discount_amount?, items[] }`. Computes manual invoice split via `CoverageCalculator`. |
| `GET` | `/invoices` | Existing billing roles | Adds `?insured_only=true` filter; returns `insurance_snapshot` and per-item `coverage_status`, `insurer_amount`, `patient_amount`. |
| `POST` | `/invoices` | Admin, Receptionist, Accountant (`403` Dentist) | Supports `apply_insurance: true` + `patient_insurance_id` (computed), or Admin/Accountant `insurance_mode: "manual"` + `manual_reason` (`403` for Receptionist). Legacy payloads omitting both flags map to manual mode. |
| `POST` | `/invoices/{invoice}/payments` | Admin, Receptionist, Accountant | Rejects `method: "insurance"` with `422` `"Insurer payments are recorded as insurer remittances."`. Historical rows remain readable in reports. |
| `GET` | `/visits/{visit}/insurance-form` | Receptionist, Admin, Accountant (`403` Dentist) | Returns form status (`not_needed \| not_printed \| pending_signature \| signed`), `bill_changed_since_print`, `patient_is_minor`, `patient_adult_age`, and form record. |
| `GET` | `/visits/{visit}/insurance-form/pdf` | Receptionist, Admin, Accountant (`403` Dentist) | Streams A4 Insurance Visit Form PDF (`IVF-xxxxxx`). Creates record if missing; regenerates snapshot while `pending_signature`; prints stored snapshot with `"SIGNED COPY"` stamp once `signed`. Audited (`insurance_form_printed`). `409` if visit has no insurer share. |
| `POST` | `/visits/{visit}/insurance-form/mark-signed` | Receptionist, Admin (`403` Accountant, Dentist) | JSON or `multipart/form-data`: `signer_type` (`patient \| guardian`; minors under `patient_adult_age` require `guardian`), `guardian_name`, `guardian_relationship`, `guardian_phone` (UgandaPhone), `signed_at?` (default now, never future), optional `scan` (`jpg \| png \| pdf`, <= 5 MB, content-sniffed, private `local` disk). Rejects `409` on hash mismatch (`"The bill changed after this form was printed. Print it again."`) or zero insurer share. Audited. |
| `POST` | `/visits/{visit}/insurance-form/void` | Admin (`403` others) | Body: `{ reason }` (min 3 chars). Marks active form `void` (audited), allowing a fresh `IVF-xxxxxx` to be generated on next print. |
| `GET` | `/insurance-forms/{form}/scan` | Receptionist, Admin, Accountant (`403` Dentist) | Authorized private scan download, audited (`insurance_form_scan_downloaded`). |
| `GET` | `/insurance-forms` | Receptionist, Admin, Accountant (`403` Dentist) | Query: `status=unsigned`, `from?`, `to?`, `provider_id?`. Lists insured visits without a signed form with `insurer_amount`, `visit_date`, `form_status`, and `days_waiting`. |
| `GET` / `PUT` | `/settings` | `GET` all authenticated; `PUT` Admin | Adds `insurance_declaration_text` (Admin editable) and `insurance_declaration_version` (auto-increments whenever text changes). |
| `GET` | `/reports/consultation-exceptions` | Admin, Accountant (`403` others) | Keeps `rows[]` / `insurance_count` / `insurance_total` for 100%-covered clearances + waivers; adds `insurance_copay_count` and `insurance_copay_total` to `totals`. |
