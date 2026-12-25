<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class InvoiceResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'invoice_number' => $this->invoice_number,
            'patient_id' => $this->patient_id,
            'patient_name' => $this->patient?->full_name ?? '',
            'patient_number' => $this->patient?->patient_number ?? '',
            'visit_id' => $this->visit_id,
            'invoice_type' => $this->invoice_type ?? 'general',
            'issued_at' => $this->issued_at?->toIso8601String(),
            'due_date' => $this->due_date?->format('Y-m-d'),
            'subtotal' => (int) $this->subtotal,
            'discount_amount' => (int) $this->discount_amount,
            'discount_reason' => $this->discount_reason,
            'insurance_amount' => (int) $this->insurance_amount,
            'insurance_provider_name' => $this->insurance_provider_name,
            'insurance_provider_id' => $this->insurance_provider_id,
            'patient_insurance_id' => $this->patient_insurance_id,
            'total' => (int) $this->total,
            'amount_paid' => (int) $this->amount_paid,
            'balance' => (int) $this->balance,
            'status' => $this->status,
            'void_reason' => $this->void_reason,
            'items' => $this->whenLoaded('items', fn () => $this->items->map(fn ($item) => [
                'id' => $item->id,
                'service_id' => $item->service_id,
                'treatment_plan_item_id' => $item->treatment_plan_item_id,
                'description' => $item->description,
                'tooth_number' => $item->tooth_number,
                'quantity' => (int) $item->quantity,
                'unit_price' => (int) $item->unit_price,
                'line_total' => (int) $item->line_total,
            ])->values()->all(), []),
            'payments' => $this->whenLoaded('payments', fn () => PaymentResource::collection($this->payments)->resolve($request), []),
        ];
    }
}
