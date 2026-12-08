# Trust Dental — Architectural & Design Decisions

| Date | Phase | Decision | Reason |
| --- | --- | --- | --- |
| 2026-12-08 | Phase 0 | Kept existing source documentation filenames (`Trust Dental Record System Implementation Plan (1).md` and `docs/design/trust_dental_design_system.md`) rather than renaming them. | Preserves owner-provided files untouched while referencing them consistently. |
| 2026-12-08 | Phase 0 | Used `"Kololo, Kampala"` instead of `"Kololo Branch"` in the sidebar footer clinic info box. | `PLAN.md` Section 6 explicitly instructs: *"Record nothing about branches in the UI."* |
| 2026-12-08 | Phase 0 | Used `14px` (`body-md`) as the default body copy size per `DESIGN.md`, even though `PLAN.md` Section 4 mentions `16px`. | `PLAN.md` Section 4 states `DESIGN.md` *"overrides any visual guess made elsewhere in this plan"*, and `DESIGN.md` specifies `body-md: 14px`. |
| 2026-12-08 | Phase 0 | Placed the `/styleguide` link inside the top-bar user dropdown menu (and on module placeholder cards) rather than adding a 9th primary sidebar item. | Keeps the primary sidebar strictly limited to the 8 clinical/admin modules defined in `PLAN.md` Section 4 and `docs/design/screens/`. |
| 2026-12-08 | Phase 0 | Defaulted the MSW mock database to start signed in as Receptionist (`Nakato Brenda`) while supporting full sign-out and sign-in as all four roles via `/login`. | Allows immediate inspection of `/styleguide` and the app shell on `npm run dev`, while `/login` lets reviewers switch between Admin, Dentist, Receptionist, and Accountant. |
