<?php

namespace App\Http\Resources;

use App\Enums\Role;
use App\Models\InsuranceVisitForm;
use App\Models\Invoice;
use App\Models\PrescriptionItem;
use App\Models\Visit;
use App\Models\VisitService;
use App\Support\ClinicTime;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class VisitResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        $checkedInAt = $this->checked_in_at;
        $waitingMinutes = null;
        if ($checkedInAt) {
            if (in_array($this->status, [Visit::STATUS_AWAITING_CONSULTATION_FEE, Visit::STATUS_WAITING_FOR_DOCTOR], true)) {
                $waitingMinutes = max(0, (int) $checkedInAt->diffInMinutes(now()));
            } elseif ($this->started_at) {
                $waitingMinutes = max(0, (int) $checkedInAt->diffInMinutes($this->started_at));
            }
        }

        $fmt = fn ($dt) => $dt ? $dt->copy()->setTimezone(ClinicTime::ZONE)->toIso8601String() : null;

        $consultationInvoice = $this->consultationInvoice;
        $treatmentInvoice = $this->relationLoaded('treatmentInvoice')
            ? $this->treatmentInvoice
            : $this->treatmentInvoice()->with('payments')->first();

        $latestReceiptPaymentId = null;
        if ($treatmentInvoice && $treatmentInvoice->relationLoaded('payments')) {
            $latestReceiptPaymentId = $treatmentInvoice->payments
                ->filter(fn ($p) => (int) $p->amount > 0)
                ->sortByDesc('paid_at')
                ->first()?->id;
        }
        if ($latestReceiptPaymentId === null && $consultationInvoice && $consultationInvoice->relationLoaded('payments')) {
            $latestReceiptPaymentId = $consultationInvoice->payments
                ->filter(fn ($p) => (int) $p->amount > 0)
                ->sortByDesc('paid_at')
                ->first()?->id;
        }

        $pendingWaiver = $this->relationLoaded('pendingWaiverRequest')
            ? $this->pendingWaiverRequest
            : $this->pendingWaiverRequest()->with('requestedBy')->first();

        $servicesLoaded = $this->relationLoaded('visitServices');
        $visitServices = $servicesLoaded ? $this->visitServices : collect();
        $prescriptionLoaded = $this->relationLoaded('prescription');
        $prescription = $prescriptionLoaded ? $this->prescription : null;
        $prescriptionItems = $prescription
            ? ($prescription->relationLoaded('items') ? $prescription->items : $prescription->items()->get())
            : collect();

        $servicesTotal = (int) $visitServices->sum(fn (VisitService $s) => $s->lineTotal());
        $clinicMedicines = $prescriptionItems->filter(fn (PrescriptionItem $i) => (bool) $i->supplied_by_clinic);
        $medicinesTotal = (int) $clinicMedicines->sum(fn (PrescriptionItem $i) => $i->lineTotal());
        $pendingMedicinesCount = $clinicMedicines
            ->filter(fn (PrescriptionItem $i) => ($i->collection_status ?? PrescriptionItem::COLLECTION_PENDING) === PrescriptionItem::COLLECTION_PENDING)
            ->count();

        $canSeeFormFlag = $request->user() && in_array(
            $request->user()->role,
            [Role::Admin, Role::Receptionist, Role::Accountant],
            true
        );

        $consInsActive = $consultationInvoice && ! in_array($consultationInvoice->status, [Invoice::STATUS_VOID, Invoice::STATUS_ABANDONED], true)
            ? (int) $consultationInvoice->insurance_amount
            : 0;
        $treatInsActive = $treatmentInvoice && ! in_array($treatmentInvoice->status, [Invoice::STATUS_VOID, Invoice::STATUS_ABANDONED], true)
            ? (int) $treatmentInvoice->insurance_amount
            : 0;
        $visitInsurerTotal = $consInsActive + $treatInsActive;

        $insuranceFormStatus = 'not_needed';
        $hasUnsignedInsuranceForm = false;
        if ($canSeeFormFlag && $visitInsurerTotal > 0 && ! in_array($this->status, [Visit::STATUS_CANCELLED, Visit::STATUS_LEFT_WITHOUT_BEING_SEEN], true)) {
            $activeForm = $this->relationLoaded('activeInsuranceVisitForm')
                ? $this->activeInsuranceVisitForm
                : $this->activeInsuranceVisitForm()->first();
            $insuranceFormStatus = $activeForm ? $activeForm->status : 'not_printed';
            $hasUnsignedInsuranceForm = $insuranceFormStatus !== InsuranceVisitForm::STATUS_SIGNED
                && in_array($this->status, [
                    Visit::STATUS_READY_FOR_BILLING,
                    Visit::STATUS_AWAITING_PAYMENT,
                    Visit::STATUS_AWAITING_MEDICINE,
                    Visit::STATUS_COMPLETED,
                ], true);
        }

        return [
            'id' => $this->id,
            'patient_id' => $this->patient_id,
            'patient_name' => $this->patient?->full_name ?? '',
            'patient_number' => $this->patient?->patient_number ?? '',
            'insurance_summary' => $this->patient?->insuranceSummary(),
            'appointment_id' => $this->appointment_id,
            'dentist_id' => $this->dentist_id,
            'dentist_name' => $this->dentist?->name ?? '',
            'status' => $this->status,
            'source' => $this->source,
            'visited_at' => $fmt($this->visited_at),
            'checked_in_at' => $fmt($this->checked_in_at),
            'started_at' => $fmt($this->started_at),
            'sent_to_billing_at' => $fmt($this->sent_to_billing_at),
            'billing_issued_at' => $fmt($this->billing_issued_at),
            'completed_at' => $fmt($this->completed_at),
            'closed_with_balance' => (bool) $this->closed_with_balance,
            'closed_with_balance_reason' => $this->closed_with_balance_reason,
            'medicine_released_early' => $this->medicine_released_early_by !== null,
            'medicine_released_early_reason' => $this->medicine_released_early_reason,
            'returned_to_doctor_count' => (int) $this->returned_to_doctor_count,
            'left_at' => $fmt($this->left_at),
            'status_reason' => $this->status_reason,
            'checked_in_by' => $this->checked_in_by,
            'waiting_minutes' => $waitingMinutes,
            'chief_complaint' => $this->chief_complaint,
            'diagnosis' => $this->diagnosis,
            'treatment_notes' => $this->treatment_notes,
            'teeth_treated' => $this->teeth_treated,
            'follow_up_date' => $this->follow_up_date?->format('Y-m-d'),
            // Consultation gate metadata (avoids extra client round-trips on queue & detail screens)
            'consultation_required' => (bool) $this->consultation_required,
            'consultation_invoice_id' => $this->consultation_invoice_id,
            'consultation_invoice_number' => $consultationInvoice?->invoice_number,
            'consultation_invoice_status' => $consultationInvoice?->status,
            'consultation_fee_amount' => $consultationInvoice ? (int) $consultationInvoice->subtotal : null,
            'consultation_insurance_amount' => $consultationInvoice ? (int) $consultationInvoice->insurance_amount : 0,
            'consultation_insurance_provider_name' => $consultationInvoice?->insurance_provider_name,
            'consultation_amount_paid' => $consultationInvoice ? (int) $consultationInvoice->amount_paid : null,
            'consultation_balance' => $consultationInvoice ? (int) $consultationInvoice->balance : null,
            'consultation_cleared_via' => $this->consultation_cleared_via,
            'consultation_cleared_note' => $this->consultation_cleared_note,
            'consultation_cleared_at' => $fmt($this->consultation_cleared_at),
            'consultation_cleared_by_name' => $this->consultationClearedBy?->name,
            'patient_insurance_id' => $this->patient_insurance_id,
            'insurance_card_seen_at' => $fmt($this->insurance_card_seen_at),
            'insurance_form_status' => $canSeeFormFlag ? $insuranceFormStatus : null,
            'has_unsigned_insurance_form' => $canSeeFormFlag ? $hasUnsignedInsuranceForm : false,
            'credited_from_visit_id' => $this->credited_from_visit_id,
            // Treatment billing & handover summary for queue & visit pages
            'treatment_invoice_id' => $treatmentInvoice?->id,
            'treatment_invoice_number' => $treatmentInvoice?->invoice_number,
            'treatment_invoice_status' => $treatmentInvoice?->status,
            'treatment_total' => $treatmentInvoice ? (int) $treatmentInvoice->total : null,
            'treatment_amount_paid' => $treatmentInvoice ? (int) $treatmentInvoice->amount_paid : null,
            'treatment_balance' => $treatmentInvoice ? (int) $treatmentInvoice->balance : null,
            'latest_receipt_payment_id' => $latestReceiptPaymentId,
            'pending_medicines_count' => $pendingMedicinesCount,
            'needs_admin_review' => (bool) $this->needs_admin_review,
            'review_note' => $this->review_note,
            'pending_waiver_request' => $pendingWaiver ? [
                'id' => $pendingWaiver->id,
                'reason' => $pendingWaiver->reason,
                'requested_by' => $pendingWaiver->requested_by,
                'requested_by_name' => $pendingWaiver->requestedBy?->name ?? '',
                'created_at' => $fmt($pendingWaiver->created_at),
            ] : null,
            // Doctor workspace lines & summary (present when loaded on detail/list views)
            'services' => $servicesLoaded ? $visitServices->map(fn (VisitService $vs) => [
                'id' => $vs->id,
                'visit_id' => $vs->visit_id,
                'service_id' => $vs->service_id,
                'description' => $vs->description,
                'tooth_number' => $vs->tooth_number,
                'quantity' => (int) $vs->quantity,
                'unit_price' => (int) $vs->unit_price,
                'line_total' => $vs->lineTotal(),
                'treatment_plan_item_id' => $vs->treatment_plan_item_id,
                'billed_invoice_id' => $vs->billed_invoice_id,
                'is_billed' => $vs->isBilled(),
            ])->values()->all() : [],
            'prescription' => $prescription ? [
                'id' => $prescription->id,
                'visit_id' => $prescription->visit_id,
                'patient_id' => $prescription->patient_id,
                'dentist_id' => $prescription->dentist_id,
                'notes' => $prescription->notes,
                'printed_at' => $fmt($prescription->printed_at),
                'items' => $prescriptionItems->map(fn (PrescriptionItem $item) => [
                    'id' => $item->id,
                    'prescription_id' => $item->prescription_id,
                    'service_id' => $item->service_id,
                    'medicine_name' => $item->medicine_name,
                    'strength' => $item->strength,
                    'unit' => $item->unit,
                    'dose' => $item->dose,
                    'frequency' => $item->frequency,
                    'duration_days' => $item->duration_days,
                    'quantity' => (int) $item->quantity,
                    'instructions' => $item->instructions,
                    'supplied_by_clinic' => (bool) $item->supplied_by_clinic,
                    'unit_price' => (int) $item->unit_price,
                    'line_total' => $item->lineTotal(),
                    'billed_invoice_id' => $item->billed_invoice_id,
                    'collection_status' => $item->collection_status ?? PrescriptionItem::COLLECTION_PENDING,
                    'handed_over_at' => $fmt($item->handed_over_at),
                    'not_collected_reason' => $item->not_collected_reason,
                ])->values()->all(),
            ] : null,
            'workspace_summary' => [
                'services_count' => $visitServices->count(),
                'services_total' => $servicesTotal,
                'medicines_count' => $prescriptionItems->count(),
                'clinic_medicines_count' => $clinicMedicines->count(),
                'medicines_total' => $medicinesTotal,
                'estimated_total' => $servicesTotal + $medicinesTotal,
            ],
        ];
    }
}
