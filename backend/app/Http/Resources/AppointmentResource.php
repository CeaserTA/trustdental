<?php

namespace App\Http\Resources;

use App\Services\AppointmentService;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class AppointmentResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'patient_id' => $this->patient_id,
            'patient_name' => $this->patient?->full_name ?? '',
            'patient_number' => $this->patient?->patient_number ?? '',
            'dentist_id' => $this->dentist_id,
            'dentist_name' => $this->dentist?->name ?? '',
            'starts_at' => AppointmentService::clinicIso($this->starts_at),
            'ends_at' => AppointmentService::clinicIso($this->ends_at),
            'status' => $this->status,
            'is_walk_in' => (bool) $this->is_walk_in,
            'visit_id' => $this->relationLoaded('visit') ? $this->visit?->id : null,
            'visit_status' => $this->relationLoaded('visit') ? $this->visit?->status : null,
            'reason' => $this->reason,
            'notes' => $this->notes,
            'created_by' => $this->created_by,
            'override_reason' => $this->override_reason,
            'overridden_by' => $this->overridden_by,
        ];
    }
}
