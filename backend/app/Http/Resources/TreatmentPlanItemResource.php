<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class TreatmentPlanItemResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        $data = [
            'id' => $this->id,
            'treatment_plan_id' => $this->treatment_plan_id,
            'service_id' => $this->service_id,
            'tooth_number' => $this->tooth_number,
            'description' => $this->description,
            'quantity' => (int) $this->quantity,
            'status' => $this->status,
            'completed_at' => $this->completed_at?->toIso8601String(),
            'visit_id' => $this->visit_id,
        ];

        if ($request->user()?->role->canViewBilling()) {
            $data['unit_price'] = (int) $this->unit_price;
            $data['billed_invoice_id'] = $this->billed_invoice_id;
        }

        return $data;
    }
}
