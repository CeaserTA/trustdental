<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class VisitResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'patient_id' => $this->patient_id,
            'appointment_id' => $this->appointment_id,
            'dentist_id' => $this->dentist_id,
            'dentist_name' => $this->dentist?->name ?? '',
            'visited_at' => $this->visited_at?->toIso8601String(),
            'chief_complaint' => $this->chief_complaint,
            'diagnosis' => $this->diagnosis,
            'treatment_notes' => $this->treatment_notes,
            'teeth_treated' => $this->teeth_treated,
            'follow_up_date' => $this->follow_up_date?->format('Y-m-d'),
        ];
    }
}
