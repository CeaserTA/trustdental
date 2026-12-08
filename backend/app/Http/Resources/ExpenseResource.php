<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class ExpenseResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'expense_category_id' => $this->expense_category_id,
            'category_name' => $this->category?->name ?? '',
            'description' => $this->description,
            'amount' => (int) $this->amount,
            'expense_date' => $this->expense_date?->format('Y-m-d'),
            'payment_method' => $this->payment_method,
            'reference' => $this->reference,
            'recorded_by' => $this->recorded_by,
            'recorded_by_name' => $this->recordedBy?->name ?? '',
        ];
    }
}
