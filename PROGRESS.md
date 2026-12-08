# Trust Dental — Build Progress

## Current Phase
**Phase 2: Patient screens (Golden Screens)** — Complete (awaiting owner approval before Phase 3).

## Completed

### Phase 0 (`phase-00-setup`)
- Initialized repository layout, Vite + React + TypeScript + Tailwind + shadcn/ui theme from `DESIGN.md`, shared UI components, formatters, `can(role, action)` permission matrix, responsive app shell, `docs/api-contract.md`, MSW Ugandan demo mocks, and `/styleguide` gate.

### Phase 1 (`phase-01-auth`)
- Built `/login`, `/forgot-password`, `/reset-password`, `ChangePasswordModal`, `SessionTimeoutWarning`, role-filtered route guards + `"You do not have access"` page, Admin `/users` management module, and mock security rules (deactivated user `403`, 5-attempt lockout `429`).

### Phase 2 (`phase-02-patients`)
- **Patients list (`/patients` — Golden Screen #1):** Search by name/phone/`TD-` number, Balance & Last visit filters, sortable & paginated dense table (12 seeded Ugandan patients), global top-bar search jumping straight to `/patients/:id`, and role-gated `Register patient` button.
- **Register & Edit Patient modal:** Fast registration with only essential fields required (`Surname`, `First name`, `Phone`, `Date of birth`, `Gender`), optional demographics/contact fields, and live duplicate warning (matching phone or similar name) with direct links to existing records.
- **Patient hub (`/patients/:id` — Golden Screen #2):** Header card with `TD-` badge, demographics, `Print registration summary`, red clinical alert strip highlighting allergies and chronic conditions, and Section 4 tabs (`Overview`, `Medical History`, `Treatment Plans`, `Visits`, `Files`, `Billing`, `Messages`).
- **Overview & History:** Personal details, Emergency contacts (add, edit, remove with confirmation), Recent visits, Outstanding balance card, Upcoming appointments, and Medical & Dental history forms (editable by Admin/Dentist, read-only for Receptionist).
- **Accountant privacy boundary:** Strictly limited to demographics, billing, and messages — no clinical alert strip, no emergency contacts, no medical/dental history, no visits/plans/files tabs (enforced in both UI and MSW mock API).
- **Printable registration summary:** Clean A4 `@media print` summary hiding sidebar/topbar.
- **Tests:** Added patient schema & duplicate normalization tests (5 test files, 21/21 Vitest tests passing).

## Next
- Wait for owner review and Golden Screen approval of Phase 2.
- Phase 3: Appointment screens (`phase-03-appointments`).
