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
