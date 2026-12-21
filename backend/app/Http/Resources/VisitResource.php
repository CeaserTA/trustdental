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
            if ($this->status === Visit::STATUS_WAITING_FOR_DOCTOR) {
                $waitingMinutes = max(0, (int) $checkedInAt->diffInMinutes(now()));
            } elseif ($this->started_at) {
                $waitingMinutes = max(0, (int) $checkedInAt->diffInMinutes($this->started_at));
            }
        }

        $fmt = fn ($dt) => $dt ? $dt->copy()->setTimezone(ClinicTime::ZONE)->toIso8601String() : null;

        return [
            'id' => $this->id,
            'patient_id' => $this->patient_id,
            'patient_name' => $this->relationLoaded('patient') ? ($this->patient?->full_name ?? '') : ($this->patient?->full_name ?? ''),
            'patient_number' => $this->relationLoaded('patient') ? ($this->patient?->patient_number ?? '') : ($this->patient?->patient_number ?? ''),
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
        ];
    }
}
