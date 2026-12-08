# Trust Dental — Build Progress

## Current Phase
**Phase 0: Frontend setup, API contract and mock layer** — Complete (awaiting owner approval before Phase 1).

## Completed

### Phase 0 (`phase-00-setup`)
- Initialized repository layout: `frontend/`, `backend/README.md`, `docs/api-contract.md`, `README.md`, `PROGRESS.md`, `DECISIONS.md`, `frontend/.env.example`.
- Set up Vite + React + TypeScript with Tailwind CSS, shadcn/ui (Radix primitives), Lucide icons, React Router, TanStack Query, React Hook Form, Zod, Vitest, and MSW.
- Mapped all tokens from `docs/design/trust_dental_design_system.md` into `frontend/tailwind.config.ts` and `frontend/src/index.css` (Inter font, light mode only, 4px/6px radii, 1px `#E2E8F0` borders, semantic status colors).
- Built shared UI components: `Button`, `Input`, `Select`, `Textarea`, `DatePicker`, `DataTable` (sorting & pagination), `Modal`, `ConfirmDialog`, `Toast`, `Tabs`, `Badge`, `EmptyState`, `PageHeader`, `FormField`, `SearchInput`, `MoneyInput`, `Card`, `DropdownMenu`.
- Built money (`formatUGX`, `parseUGX`) and date/time/phone formatters and the `can(role, action)` permission matrix helper, with Vitest unit tests.
- Built the responsive App Shell (fixed 240px desktop sidebar, tablet/phone drawer, 64px top bar with global patient search and user menu), role-filtered navigation, placeholder pages for every module, and mock login for all four roles.
- Wrote the full Phase 0 draft of `docs/api-contract.md` and typed API client layer (`frontend/src/api/`) supporting `VITE_MOCKED_MODULES`.
- Configured MSW (`frontend/src/mocks/`) with `localStorage`-persisted Ugandan clinic seed data and auth/patient/appointment/settings handlers.
- Built `/styleguide` showcasing tokens, typography, all components/states, and the three dashboard patterns (stat card, quick actions grid, upcoming appointments panel).

## Next
- Wait for owner review and approval of Phase 0 and `/styleguide`.
- Phase 1: Login, roles and users screens (`phase-01-auth`).
