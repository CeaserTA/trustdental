<?php

namespace App\Models;

use App\Traits\Auditable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\SoftDeletes;

class VisitService extends Model
{
    use SoftDeletes, Auditable;

    protected $fillable = [
        'visit_id',
        'service_id',
        'description',
        'tooth_number',
        'quantity',
        'unit_price',
        'treatment_plan_item_id',
        'billed_invoice_id',
        'created_by',
    ];

    protected function casts(): array
    {
        return [
            'quantity' => 'integer',
            'unit_price' => 'integer',
        ];
    }

    public function visit(): BelongsTo
    {
        return $this->belongsTo(Visit::class);
    }

    public function service(): BelongsTo
    {
        return $this->belongsTo(Service::class);
    }

    public function treatmentPlanItem(): BelongsTo
    {
        return $this->belongsTo(TreatmentPlanItem::class);
    }

    public function createdBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    /**
     * Protects against double billing through both the visit-service billing path
     * and the legacy manual treatment-plan-item invoice path.
     */
    public function isBilled(): bool
    {
        if ($this->billed_invoice_id !== null) {
            return true;
        }

        if ($this->treatment_plan_item_id !== null) {
            $planItem = $this->relationLoaded('treatmentPlanItem')
                ? $this->treatmentPlanItem
                : $this->treatmentPlanItem()->first();

            return $planItem?->billed_invoice_id !== null;
        }

        return false;
    }

    public function lineTotal(): int
    {
        return (int) $this->quantity * (int) $this->unit_price;
    }
}
