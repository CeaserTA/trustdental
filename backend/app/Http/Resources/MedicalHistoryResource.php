<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class MedicalHistoryResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'patient_id' => $this->patient_id,
            'allergies' => $this->allergies,
            'current_medications' => $this->current_medications,
            'chronic_conditions' => $this->chronic_conditions,
            'previous_surgeries' => $this->previous_surgeries,
            'is_pregnant' => (bool) $this->is_pregnant,
            'smoker' => (bool) $this->smoker,
            'other_notes' => $this->other_notes,
            'updated_at' => $this->updated_at?->toIso8601String(),
            'updated_by_name' => $this->whenLoaded('updatedBy', fn () => $this->updatedBy?->name),
        ];
    }
}
