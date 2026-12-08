# Trust Dental — Build Progress

## Current Phase
**Phase 4: Clinical record screens** — Complete. Moving to Phase 5 (Billing and payment screens).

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

## Next
- Wait for owner review and approval of Phase 3.
- Phase 4: Clinical record screens (`phase-04-clinical`).
