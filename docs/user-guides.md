# Trust Dental Record System — Role User Guides

## 1. Receptionist Guide
- **Dashboard (`/`):** View today's appointments, check patients in with one click (`Check in`), and monitor awaiting payments.
- **Registering Patients (`/patients`):** Click **New Patient**. As you type name and phone, the system automatically checks for potential duplicates before creating a `TD-000xxx` patient number.
- **Appointments (`/appointments`):** Switch between **Week**, **Day**, and **List** views. If a dentist is already booked, the system highlights the conflict and offers a one-click **Use suggested slot** button (respecting the `12:30–13:30` lunch break).
- **Uploading Documents (`/patients/:id` → `Files`):** Upload signed consent forms and administrative documents (`document`, `consent`, `other`, up to 10 MB). Clinical X-rays and intra-oral photos are restricted to Dentists and Admins.
- **Billing & Receipts (`/billing`):** Create invoices from completed procedures or clinic services (discounts above the clinic approval limit require Admin or Accountant approval), record payments (Cash, Mobile Money, Card, Insurance), and print A4 invoices or 80mm narrow receipts.
- **SMS (`/sms`):** Send manual reminders, resend failed messages, and manage per-patient SMS opt-out switches.

## 2. Dentist Guide
- **Today's Queue (`/` and `/appointments`):** View your checked-in patients in order. Start and complete your own appointments (appointments belonging to other dentists are read-only).
- **Medical & Dental History (`/patients/:id` → `Medical History`):** Review allergy banners prominently at the top of the patient header and update medical/dental history (every change is audited).
- **Recording Visits (`/patients/:id` → `Visits`):** Record chief complaint, diagnosis, treatment notes, teeth treated, and follow-up dates.
- **Treatment Plans (`/patients/:id` → `Treatment Plans`):** Build multi-step treatment plans from the UGX service price list. Marking a procedure **Complete** attaches it to a visit and makes it billable at reception without double-billing.
- **Clinical Files (`/patients/:id` → `Files`):** Upload X-rays, intra-oral photos, and consent forms (JPEG, PNG, WebP, PDF, max 10 MB). All file downloads are authenticated and logged.

## 3. Accountant Guide
- **Financial Privacy Boundary:** Accountants have full access to billing, invoices, payments, expenses, financial reports, and financial audit logs, and **never** see clinical notes, medical/dental histories, allergies, or patient files.
- **Invoices, Discounts, Voids & Reversals (`/billing`):** Approve discounts above the front-desk limit, void unpaid invoices with a mandatory reason, and reverse erroneous payments with a mandatory reason (payments are never deleted; reversals create negative offset entries).
- **Expenses & Reports (`/reports`):** Record clinic expenses by category, filter Profit & Loss by date range, reconcile the Daily Cash Summary, export CSVs, and print PDF summaries.
- **Audit Log (`/settings` / `/audit-logs`):** Review all financial changes (`Invoice`, `Payment`, `Expense`, `ExpenseCategory`).

## 4. Admin Guide
- **Staff Accounts (`/users`):** Create staff accounts for Admin, Dentist, Receptionist, and Accountant roles; deactivate departing staff (blocks login immediately while preserving full historical audit trails); reset temporary passwords.
- **Clinic Settings & Audit Log (`/settings`):** Manage clinic contact info, working hours, default appointment duration, discount approval limit, invoice footer, and inspect the complete clinical + financial Audit Log.
- **SMS Templates & Automations (`/sms`):** Edit message templates with `{patient_name}`, `{date}`, `{time}`, `{dentist_name}`, `{balance}`, and `{clinic_name}` placeholders, and toggle automated confirmations, reminders, payment reminders, and follow-ups.
