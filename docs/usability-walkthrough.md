# Trust Dental — Frontend Usability Walkthrough Checklist (Part A Sign-Off)

Use this checklist to walk through every role's daily workflow against the mock API (`npm run dev` inside `frontend/`). All seeded accounts use password `Password123!`.

## 1. Receptionist (`brenda.nakato@trustdental.ug`)
- [ ] Sign in at `/login`; confirm sidebar shows only `Dashboard`, `Patients`, `Appointments`, `Billing`, `SMS`.
- [ ] On `/` (Dashboard), click **Check in** on a scheduled appointment and verify its badge updates to `Checked in`.
- [ ] Click **Register patient**, enter an existing phone (`+256 772 123 456`), verify the amber **Possible duplicate patient found** warning appears, then register a new patient using only the 5 required fields.
- [ ] Open `Namukasa Grace (TD-000123)` via the top-bar global search box; verify the red **Allergy: Penicillin** strip at the top, add/edit/remove an emergency contact, and click **Print registration summary**.
- [ ] Go to `/appointments` (Week View), click **Book appointment**, attempt to double-book Dr. Nabukenya Ruth at `09:15`, verify the `409` conflict message + **Use suggested slot** button.
- [ ] Open `/billing/invoices/245`, click **Record payment**, record a partial payment, verify balance updates and receipt prints cleanly (`Print receipt` / `Print invoice`).
- [ ] Go to `/sms`, click **Resend** on the failed message and send a manual SMS.

## 2. Dentist (`ruth.nabukenya@trustdental.ug`)
- [ ] Sign in; confirm sidebar shows only `Dashboard`, `Patients`, `Appointments`, `Billing`.
- [ ] Open `/appointments`; verify it defaults to **Today's queue** showing Dr. Nabukenya Ruth's patients in order (`#1`, `#2`, `#3`) with one-click `Start visit` / `Check in`.
- [ ] Open `Namukasa Grace (TD-000123)`:
  - Update **Medical History** and confirm the top allergy/condition banner updates immediately.
  - Record a new clinical **Visit** with chief complaint, diagnosis, treatment notes, and teeth treated.
  - Open **Treatment Plans**, add a procedure from the UGX service list, and mark a planned item **Complete** (verifying it becomes `Ready to bill`).
  - Open **Files**, click **View image** on the periapical X-ray, and upload a new file.

## 3. Accountant (`ronald.mugisha@trustdental.ug`)
- [ ] Sign in; confirm sidebar shows `Dashboard`, `Patients`, `Appointments`, `Billing`, `Reports`, `SMS` (no `Users` or `Settings`).
- [ ] Open `Namukasa Grace (TD-000123)`; confirm **no allergy banner**, **no Medical History / Treatment Plans / Visits / Files tabs**, and limited demographics only.
- [ ] Open `/billing/invoices/245`; verify **Void** and **Reverse** payment actions require a plain-language reason.
- [ ] Open `/reports`; filter by date range, verify Profit & Loss totals match payments minus expenses, record a new clinic expense, open **Daily cash summary**, and click **Export CSV**.

## 4. Admin (`admin@trustdental.ug`)
- [ ] Sign in; confirm all 8 sidebar items are visible.
- [ ] Open `/users`; create a new staff user, edit their role, reset their password, and deactivate/reactivate them (confirming self-deactivation is disabled).
- [ ] Open `/sms`; edit an SMS template with live placeholder preview and toggle automations.
- [ ] Open `/settings`; update clinic details and discount approval limit, inspect the **Audit log** tab, and test **Reset demo data**.
- [ ] Verify `/users` is blocked with **"You do not have access"** when signed in as Receptionist, Dentist, or Accountant.
