<?php

namespace App\Http\Resources;

use App\Models\Visit;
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
        $pendingWaiver = $this->relationLoaded('pendingWaiverRequest')
            ? $this->pendingWaiverRequest
            : $this->pendingWaiverRequest()->with('requestedBy')->first();

        return [
            'id' => $this->id,
            'patient_id' => $this->patient_id,
            'patient_name' => $this->patient?->full_name ?? '',
            'patient_number' => $this->patient?->patient_number ?? '',
            'appointment_id' => $this->appointment_id,
            'dentist_id' => $this->dentist_id,
            'dentist_name' => $this->dentist?->name ?? '',
            'status' => $this->status,
            'source' => $this->source,
            'visited_at' => $fmt($this->visited_at),
            'checked_in_at' => $fmt($this->checked_in_at),
            'started_at' => $fmt($this->started_at),
            'sent_to_billing_at' => $fmt($this->sent_to_billing_at),
            'completed_at' => $fmt($this->completed_at),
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
            'consultation_amount_paid' => $consultationInvoice ? (int) $consultationInvoice->amount_paid : null,
            'consultation_balance' => $consultationInvoice ? (int) $consultationInvoice->balance : null,
            'consultation_cleared_via' => $this->consultation_cleared_via,
            'consultation_cleared_at' => $fmt($this->consultation_cleared_at),
            'consultation_cleared_by_name' => $this->consultationClearedBy?->name,
            'credited_from_visit_id' => $this->credited_from_visit_id,
            'needs_admin_review' => (bool) $this->needs_admin_review,
            'review_note' => $this->review_note,
            'pending_waiver_request' => $pendingWaiver ? [
                'id' => $pendingWaiver->id,
                'reason' => $pendingWaiver->reason,
                'requested_by' => $pendingWaiver->requested_by,
                'requested_by_name' => $pendingWaiver->requestedBy?->name ?? '',
                'created_at' => $fmt($pendingWaiver->created_at),
            ] : null,
        ];
    }
}
