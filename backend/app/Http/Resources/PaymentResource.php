<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class PaymentResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'receipt_number' => $this->receipt_number,
            'invoice_id' => $this->invoice_id,
            'patient_id' => $this->patient_id,
            'amount' => (int) $this->amount,
            'method' => $this->method,
            'reference' => $this->reference,
            'paid_at' => $this->paid_at?->toIso8601String(),
            'received_by' => $this->received_by,
            'received_by_name' => $this->receivedBy?->name ?? '',
            'notes' => $this->notes,
        ];
    }
}
