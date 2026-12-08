<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class DentalHistoryResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'patient_id' => $this->patient_id,
            'last_dental_visit' => $this->last_dental_visit?->format('Y-m-d'),
            'chief_complaint_at_registration' => $this->chief_complaint_at_registration,
            'previous_treatments' => $this->previous_treatments,
            'habits' => $this->habits,
            'notes' => $this->notes,
            'updated_at' => $this->updated_at?->toIso8601String(),
        ];
    }
}
