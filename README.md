# Trust Dental Record System

Web-based clinical records, scheduling, and billing system for Trust Dental Clinic (Kololo, Kampala, Uganda).

## Repository Layout

- `frontend/` — React + Vite + TypeScript SPA with Tailwind CSS, shadcn/ui (Radix primitives), React Router, TanStack Query, React Hook Form, Zod, and MSW mock API.
- `backend/` — Laravel 12 REST API for staff and public website data and bookings.
- `website/` — Next.js public site and booking experience.
- `docs/` — API contract (`docs/api-contract.md`) and design system / screen references (`docs/design/`).
- `PROGRESS.md` — Current phase status and completed work.
- `DECISIONS.md` — Architectural or design deviations from the implementation plan.

## Frontend Commands

Run from `frontend/`:

```bash
# Install dependencies
npm install

# Start development server with the Laravel API
npm run dev

# Run TypeScript type check
npm run typecheck

# Run unit tests (Vitest)
npm run test

# Production build
npm run build
```

## Mock Mode & Demo Accounts

Set `VITE_MOCKED_MODULES=all` to run against the browser MSW demo data. The staff app uses Laravel by default.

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

In demo mode, website edits update the staff mock's `GET /api/v1/public/site` response. The public site uses Laravel when configured in W5. See the [API contract](docs/api-contract.md#15-staff-booking-and-website-content).

The inbox opens its detail panel when a request is reviewed and includes filters for all request statuses. The dentist and insurer panels use the existing mock directories and neutral initials until approved media is uploaded. Display order is edited numerically for listings and with move buttons for FAQs.

## W4 Laravel setup

From `backend/`, point `.env` at the existing Trust Dental database and run:

```powershell
php artisan migrate
php artisan db:seed --class=WebsiteContentSeeder
php artisan serve --host=127.0.0.1 --port=8000
```

This workstation uses XAMPP MariaDB on port 3307. Start the staff app with `VITE_MOCKED_MODULES` empty and the Laravel API on the same browser hostname as the staff app. Use the configured staff accounts for that database.

Configure `PUBLIC_WEBSITE_ORIGIN` and `TURNSTILE_SECRET_KEY` for public bookings. Use the published Turnstile test secret for local development. For on-demand revalidation set `WEBSITE_REVALIDATION_URL` in Laravel and the same `WEBSITE_REVALIDATION_SECRET` in Laravel and Next.js. The public media API serves optimized images from Laravel's public disk. The existing Laravel scheduler runs booking retention daily.

For W5 public site setup, see the [website README](website/README.md). For hosting and live verification, use the [Verpex runbook](docs/deployment-verpex.md#public-website-on-verpex-w5).
