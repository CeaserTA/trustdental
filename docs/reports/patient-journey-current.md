# Trust Dental Record System — Current Patient Journey

> **Last updated:** 2026-12-23 (`feat-visit-billing`)
> **Scope:** Authoritative end-to-end documentation of the implemented patient journey from clinic arrival through billing, payment, medicine handover, and visit completion.

---

## 1. End-to-End Flowchart

```mermaid
flowchart TD
    A["Patient arrives at reception"] --> B{"Returning patient?"}
    B -- "No" --> C["Reception registers patient (/patients/new)"]
    B -- "Yes" --> D["Find patient in search or Appointments"]
    C --> E{"Booked appointment or Walk-in?"}
    D --> E
    E -- "Booked (today)" --> F["POST /appointments/{id}/check-in"]
    E -- "Walk-in (on-duty dentist)" --> G["POST /visits/walk-in"]
    F --> H{"consultation_fee_required?"}
    G --> H
    H -- "No or same-day credit" --> K["Status: waiting_for_doctor"]
    H -- "Yes" --> I["Status: awaiting_consultation_fee\n(Consultation invoice created atomically)"]
    I --> J{"How is consultation cleared?"}
    J -- "Full payment (cash/MoMo/card)" --> K
    J -- "Active covering insurance" --> K
    J -- "Admin waiver (or approved request)" --> K
    J -- "Patient leaves" --> L1["Status: left_without_being_seen\n(Unpaid=void, Partial=abandoned, Full=paid + Admin review)"]
    J -- "Undo check-in (0 payments)" --> L2["Status: cancelled (appointment restored)"]
    K --> M["Assigned Dentist or Admin: Start visit\nStatus: with_doctor"]
    M --> N["Doctor Workspace (/patients/{id}/visits/{visitId})\nDiagnosis, performed services, prescription, notes"]
    N --> O["POST /visits/{id}/send-to-billing\nStatus: ready_for_billing (clinical notes lock)"]
    O --> P["Receptionist/Admin: Review bill (/visits/{id}/billing)"]
    P --> Q{"Correction needed?"}
    Q -- "Yes (Return to doctor + reason)" --> M
    Q -- "No (Issue bill + adjustments)" --> R{"Treatment balance > 0?"}
    R -- "Yes" --> S["Status: awaiting_payment\n(Treatment invoice issued)"]
    R -- "No (0 lines, 100% insured/discount)" --> T{"Clinic medicines pending?"}
    S --> U["Take payment (partial stays awaiting_payment;\nfull payment reaches balance 0)"]
    S -- "Admin: Close with balance" --> W["Status: completed\n(Invoice stays in outstanding balances)"]
    U --> T
    T -- "Yes" --> V["Status: awaiting_medicine (Collect medicine)\nHand over / Not collected"]
    T -- "No" --> W2["Status: completed (completed_at set)"]
    V --> W2
```

---

## 2. Visit State Machine (`App\Services\VisitStateMachine`)

Every status change in the system passes through `VisitStateMachine::transition()` inside a locked database transaction, syncing the linked appointment and writing an audit log entry (`visit_status_changed`).

```mermaid
stateDiagram-v2
    [*] --> awaiting_consultation_fee : Check-in / Walk-in (fee required)
    [*] --> waiting_for_doctor : Check-in / Walk-in (fee off or same-day credit)

    awaiting_consultation_fee --> waiting_for_doctor : System (full payment / insurance / Admin waiver)
    awaiting_consultation_fee --> left_without_being_seen : Receptionist / Admin / EOD (reason)
    awaiting_consultation_fee --> cancelled : Receptionist / Admin undo check-in (0 payments)

    waiting_for_doctor --> awaiting_consultation_fee : System (consultation payment reversed)
    waiting_for_doctor --> with_doctor : Assigned Dentist / Admin (Start)
    waiting_for_doctor --> left_without_being_seen : Receptionist / Admin / EOD (reason)
    waiting_for_doctor --> cancelled : Receptionist / Admin undo check-in (0 payments)

    with_doctor --> ready_for_billing : Assigned Dentist / Admin (Send to billing, diagnosis required)

    ready_for_billing --> with_doctor : Receptionist / Admin (Return to doctor, reason, before issue)
    ready_for_billing --> awaiting_payment : System (treatment bill issued, balance > 0)
    ready_for_billing --> awaiting_medicine : System (balance = 0 or no-charge, clinic meds pending)
    ready_for_billing --> completed : System (balance = 0 or no-charge, no clinic meds pending)

    awaiting_payment --> ready_for_billing : System (treatment invoice voided with 0 payments)
    awaiting_payment --> awaiting_medicine : System (treatment balance reaches 0, clinic meds pending)
    awaiting_payment --> completed : System (balance = 0, no meds) or Admin Close with balance

    awaiting_medicine --> awaiting_payment : System (payment reversed while 0 items handed over)
    awaiting_medicine --> completed : System (last clinic med handled + balance 0) or Admin Close with balance

    completed --> [*]
    left_without_being_seen --> [*]
    cancelled --> [*]
```

---

## 3. Roles, Gates & Protections

| Stage | Allowed Roles | Hard API Gates |
| --- | --- | --- |
| **Registration & Check-in / Walk-in** | Receptionist, Admin (`403` Dentist, Accountant) | Clinic hours, lunch break, dentist shift & walk-in cutoff (`DentistAvailabilityService`). Consultation invoice created atomically in same DB transaction (full rollback on failure). |
| **Consultation Clearance** | Payment/Insurance: Receptionist, Admin; Waiver: **Admin only**; Emergency waiver request: Receptionist, Dentist, Admin | Starting visit (`POST /visits/{id}/start`) returns `409` unless `consultation_cleared_at` is set (or `consultation_required = false`). Discounts blocked (`422`) on consultation invoices. |
| **Clinical Treatment (Doctor Workspace)** | Assigned Dentist, Admin (Receptionist read-only + print Rx; **Accountant `403`**) | Editable ONLY in `with_doctor`. Service & medicine prices copied from catalog (never editable by doctor). Consultation & medicines blocked from clinical services picker. FDI tooth regex enforced. Soft allergy alert audited. |
| **Send to Billing** | Assigned Dentist, Admin | Requires non-empty `diagnosis` (`422`); empty visits (0 services & 0 medicines) require `confirm_empty: true` (`422`). Locks clinical notes, services, and prescription. |
| **Bill Preview & Issue** | Receptionist, Admin (**Accountant `403`**, Dentist `403`) | Preview excludes diagnosis and clinical notes. Atomic issuance with row locks (`409` on duplicate). Marks `billed_invoice_id` on `visit_services`, `prescription_items`, and `treatment_plan_items`. Manual `POST /invoices` returns `409 "Bill this through the visit."` for in-flight visit lines. Receptionist discounts capped at `discount_approval_limit`. |
| **Payment & Reversal** | Payment: Receptionist, Admin, Accountant; Reversal/Void: Admin, Accountant | Full payment (`balance = 0`) automatically advances `awaiting_payment -> awaiting_medicine` or `completed`. Partial payment never advances. Reversing a treatment payment returns `409` if any medicine was handed over or visit is `completed`. Voiding unpaid treatment invoice releases all billed lines and returns visit to `ready_for_billing`. |
| **Medicine Handover** | Receptionist, Admin; Early release: **Admin only** (**Accountant `403`**) | Blocked (`409 "The bill has not been paid."`) until `awaiting_medicine` unless Admin approves `release-early` with reason. Idempotent per item. `not-collected` requires reason and never auto-refunds. Auto-completes when last clinic item is handled and balance is `0`. External (`supplied_by_clinic = false`) medicines never require handover and are never billed. |
| **Statement PDF** | Receptionist, Admin, Accountant (`403` Dentist) | A4 and 80mm thermal statement listing consultation + treatment lines, discounts, insurance, all payments with receipt numbers, and final balance. Contains **zero clinical data**. |

---

## 4. Exception Flows
- **Patient leaves before being seen (`left_without_being_seen`):**
  - `0` paid → consultation invoice auto-voided (`"Left before being seen"`).
  - Partial payment (`0 < amount_paid < total`) → invoice becomes **`abandoned`** (`"Closed: patient left"`, `balance = 0`, `amount_paid` preserved for cash reports, excluded from billed service revenue and outstanding balances) + `needs_admin_review = true`.
  - Full payment → invoice stays `paid` + `needs_admin_review = true` (eligible for same-day credit if patient returns).
- **Return to doctor (`ready_for_billing -> with_doctor`):** Receptionist/Admin with required reason before treatment bill is issued; increments `returned_to_doctor_count` and unlocks editing for the assigned Dentist.
- **Void & reissue:** Voiding an unpaid treatment invoice releases `billed_invoice_id` on `visit_services`, `prescription_items`, and `treatment_plan_items`, moving the visit back to `ready_for_billing`.
- **Admin early medicine release (`release-early`):** Allows handover while `awaiting_payment` (audited); visit does not auto-complete while balance > 0.
- **Admin close with balance (`close-with-balance`):** Marks `completed` (`closed_with_balance = true`) while leaving the treatment invoice open in outstanding balances and surfacing it in Admin **Needs attention**.

---

## 5. Happy-Path Click Counts (1 Clinical Service + 1 Clinic-Supplied Medicine)

### Receptionist — Full Front-Desk Journey
- **Check-in & Consultation fee (booked patient):**
  1. Click **Check in** (1)
  2. Click **Take payment** (1) → Click **Save payment** (1) → Click **Print receipt** (1) = **4 clicks**
- **From `Sent to billing` to `Visit completed` (1 service + 1 clinic medicine):**
  1. On **Appointments → Today's queue**, click **Review bill** on the `Ready for billing` row (1)
  2. On `/visits/{id}/billing`, click **Issue and take payment** (1) *(issues treatment invoice and immediately opens the payment modal pre-filled with the exact balance)*
  3. Click **Save payment** in the payment modal (1) → optionally click **Print receipt** (1) → close modal (1) *(visit auto-advances to `Collect medicine`)*
  4. Click **Hand over all (1)** in the Clinic medicines handover card (1) *(visit auto-completes)*
  - **Total Receptionist clicks from `Sent to billing` → `Visit completed`: 5 clicks** (4 without printing receipt; 6 if issuing and taking payment in separate clicks).

### Dentist — Clinical Workspace (`waiting_for_doctor` → `ready_for_billing`)
1. On **My queue**, click **Start** on waiting patient (1) *(opens Doctor Workspace automatically)*
2. Enter diagnosis (focus + type)
3. Add 1 service: **Add service** → select service → **Add service** (3)
4. Add 1 clinic medicine: **Add medicine** → select medicine → enter dose/frequency → **Add medicine** (3)
5. Optional: **Print prescription** (1)
6. **Send to billing** → confirm **Send to billing** (2)
- **Total Dentist clicks (Start → Send to billing): 9 clicks** (10 including Print prescription).
