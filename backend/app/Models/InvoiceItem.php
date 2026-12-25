<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class InvoiceItem extends Model
{
    public const COVERAGE_COVERED = 'covered';
    public const COVERAGE_EXCLUDED = 'excluded';
    public const COVERAGE_NOT_APPLICABLE = 'not_applicable';

    protected $fillable = [
        'invoice_id',
        'service_id',
        'treatment_plan_item_id',
        'description',
        'tooth_number',
        'quantity',
        'unit_price',
        'line_total',
        'coverage_status',
        'insurer_amount',
        'patient_amount',
    ];

    protected function casts(): array
    {
        return [
            'quantity' => 'integer',
            'unit_price' => 'integer',
            'line_total' => 'integer',
            'insurer_amount' => 'integer',
            'patient_amount' => 'integer',
        ];
    }

    public function invoice(): BelongsTo
    {
        return $this->belongsTo(Invoice::class);
    }

    public function service(): BelongsTo
    {
        return $this->belongsTo(Service::class);
    }
}
