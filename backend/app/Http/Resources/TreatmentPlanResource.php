<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class TreatmentPlanResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'patient_id' => $this->patient_id,
            'dentist_id' => $this->dentist_id,
            'dentist_name' => $this->dentist?->name ?? '',
            'title' => $this->title,
            'status' => $this->status,
            'notes' => $this->notes,
            'created_at' => $this->created_at?->toIso8601String(),
            'items' => TreatmentPlanItemResource::collection(
                $this->whenLoaded('items', fn () => $this->items, collect())
            )->resolve($request),
        ];
    }
}
