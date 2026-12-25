<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class InvoiceResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        $snap = $this->relationLoaded('insuranceSnapshot')
            ? $this->insuranceSnapshot
            : $this->insuranceSnapshot()->first();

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
            'insurance_snapshot' => $snap ? [
                'provider_name' => $snap->provider_name,
                'member_number' => $snap->member_number,
                'policy_number' => $snap->policy_number,
                'scheme_name' => $snap->scheme_name,
                'employer_name' => $snap->employer_name,
                'principal_name' => $snap->principal_name,
                'principal_member_number' => $snap->principal_member_number,
                'relationship_to_principal' => $snap->relationship_to_principal,
                'copay_percent' => $snap->copay_percent,
                'mode' => $snap->mode,
                'manual_reason' => $snap->manual_reason,
            ] : null,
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
                'coverage_status' => $item->coverage_status ?? 'not_applicable',
                'insurer_amount' => (int) ($item->insurer_amount ?? 0),
                'patient_amount' => $item->patient_amount !== null ? (int) $item->patient_amount : (int) $item->line_total,
            ])->values()->all(), []),
            'payments' => $this->whenLoaded('payments', fn () => PaymentResource::collection($this->payments)->resolve($request), []),
        ];
    }
}
