# Trust Dental — Build Progress

## Current Phase
**Phase 1: Login, roles and users screens** — Complete (awaiting owner approval before Phase 2).

## Completed

### Phase 0 (`phase-00-setup`)
- Initialized repository layout, Vite + React + TypeScript + Tailwind + shadcn/ui theme from `DESIGN.md`, shared UI components, formatters, `can(role, action)` permission matrix, responsive app shell, `docs/api-contract.md`, MSW Ugandan demo mocks, and `/styleguide` gate.

### Phase 1 (`phase-01-auth`)
- **Authentication flows:** Polished `/login` (with `Forgot password?` link, `422`/`403`/`429` plain-language alerts, and post-login redirect to requested route), `/forgot-password`, `/reset-password`, `ChangePasswordModal` in the top-bar user menu, and `SessionTimeoutWarning` modal after inactivity with automatic sign-out countdown.
- **Route guards & role menus:** Verified role-filtered sidebar menus and `RequirePermission` route guards rendering the `"You do not have access"` page for unauthorized routes.
- **Admin Users module (`/users`):** Search, role filter, status filter, sortable & paginated table, `Add user` modal, `Edit` user/role modal, `Reset password` modal, and `Deactivate`/`Activate` confirmation dialog (blocking self-deactivation).
- **Mock security rules:** Enforced deactivated-account login block (`403`), 5-attempt failed login lockout (`429` for 5 minutes), password reset token verification, and Admin-only enforcement (`403`) on `/api/v1/users*`.
- **Error handling & tests:** Added centralized plain-language error helpers (`getPlainErrorMessage`, `getFieldErrors`) and Vitest unit tests covering auth/user Zod schemas and error mapping (17/17 tests passing).

## Next
- Wait for owner review and approval of Phase 1.
- Phase 2: Patient screens (`phase-02-patients`).
