<?php

namespace App\Http\Resources;

use App\Support\ClinicTime;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class WaiverRequestResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        $fmt = fn ($dt) => $dt ? $dt->copy()->setTimezone(ClinicTime::ZONE)->toIso8601String() : null;
        $visit = $this->visit;
        $invoice = $visit?->consultationInvoice;

        return [
            'id' => $this->id,
            'visit_id' => $this->visit_id,
            'patient_id' => $visit?->patient_id,
            'patient_name' => $visit?->patient?->full_name ?? '',
            'patient_number' => $visit?->patient?->patient_number ?? '',
            'dentist_name' => $visit?->dentist?->name ?? '',
            'consultation_fee_amount' => $invoice ? (int) $invoice->subtotal : null,
            'consultation_invoice_number' => $invoice?->invoice_number,
            'requested_by' => $this->requested_by,
            'requested_by_name' => $this->requestedBy?->name ?? '',
            'reason' => $this->reason,
            'status' => $this->status,
            'decided_by' => $this->decided_by,
            'decided_by_name' => $this->decidedBy?->name,
            'decided_at' => $fmt($this->decided_at),
            'decision_note' => $this->decision_note,
            'created_at' => $fmt($this->created_at),
        ];
    }
}
