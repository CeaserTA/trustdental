# Trust Dental Record System

Web-based clinical records, scheduling, and billing system for Trust Dental Clinic (Kololo, Kampala, Uganda).

## Repository Layout

- `frontend/` — React + Vite + TypeScript SPA with Tailwind CSS, shadcn/ui (Radix primitives), React Router, TanStack Query, React Hook Form, Zod, and MSW mock API.
- `backend/` — Laravel 12 REST API (to be built in Part B, Phases 10–17).
- `docs/` — API contract (`docs/api-contract.md`) and design system / screen references (`docs/design/`).
- `PROGRESS.md` — Current phase status and completed work.
- `DECISIONS.md` — Architectural or design deviations from the implementation plan.

## Frontend Commands

Run from `frontend/`:

```bash
# Install dependencies
npm install

# Start development server with MSW mocks enabled
npm run dev

# Run TypeScript type check
npm run typecheck

# Run unit tests (Vitest)
npm run test

# Production build
npm run build
```

## Mock Mode & Demo Accounts

By default, all modules run against the browser MSW mock API (`VITE_MOCKED_MODULES` in `frontend/.env.example`) with realistic Ugandan clinic demo data persisted in `localStorage`.

Seeded demo accounts (password for all: `Password123!`):

| Role | Name | Email |
| --- | --- | --- |
| Admin | Kigozi David | `admin@trustdental.ug` |
| Dentist | Dr. Nabukenya Ruth | `ruth.nabukenya@trustdental.ug` |
| Receptionist | Nakato Brenda | `brenda.nakato@trustdental.ug` |
| Accountant | Mugisha Ronald | `ronald.mugisha@trustdental.ug` |

Visit `/styleguide` after signing in to inspect all design tokens, shared UI components, states, and the three dashboard patterns.

## W3 staff preview

Start the staff app from `frontend/` in PowerShell:

```powershell
$env:VITE_MOCKED_MODULES = 'all'
npm.cmd run dev -- --host localhost --port 5173 --strictPort
```

Open `http://localhost:5173/booking-requests`. The demo opens as Receptionist. Select a seeded request to link an existing patient or enter new patient details, then confirm and open the mock appointment calendar. Sign out and use the Admin demo account above to open the Website section.

Website edits are immediately available in the staff mock's `GET /api/v1/public/site` response. The separate landing page on port 3000 continues serving its own local content until W5. The draft staff endpoints are in the [API contract](docs/api-contract.md#15-staff-booking-and-website-content-w3-draft).

The inbox opens its detail panel when a request is reviewed and includes filters for all request statuses. The dentist and insurer panels use the existing mock directories and neutral initials until approved media is uploaded. Display order is edited numerically for listings and with move buttons for FAQs.

Run the existing Laravel API from `backend/` with `php artisan serve --host=127.0.0.1 --port=8000`. Set `DB_PORT` in that terminal if the local MariaDB instance uses a different port. On this workstation, XAMPP MariaDB serves the existing Trust Dental database on port 3307 because a separate MySQL service occupies 3306. The W3 staff demo uses browser storage for bookings, patients, appointments and website edits.
