<?php

namespace App\Models;

use App\Traits\Auditable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class PrescriptionItem extends Model
{
    use Auditable;

    public const COLLECTION_PENDING = 'pending';
    public const COLLECTION_HANDED_OVER = 'handed_over';
    public const COLLECTION_NOT_COLLECTED = 'not_collected';

    public const COLLECTION_STATUSES = [
        self::COLLECTION_PENDING,
        self::COLLECTION_HANDED_OVER,
        self::COLLECTION_NOT_COLLECTED,
    ];

    protected $fillable = [
        'prescription_id',
        'service_id',
        'medicine_name',
        'strength',
        'unit',
        'dose',
        'frequency',
        'duration_days',
        'quantity',
        'instructions',
        'supplied_by_clinic',
        'unit_price',
        'billed_invoice_id',
        'collection_status',
        'handed_over_at',
        'handed_over_by',
        'not_collected_reason',
        'not_collected_by',
    ];

    protected function casts(): array
    {
        return [
            'duration_days' => 'integer',
            'quantity' => 'integer',
            'supplied_by_clinic' => 'boolean',
            'unit_price' => 'integer',
            'handed_over_at' => 'datetime',
        ];
    }

    public function prescription(): BelongsTo
    {
        return $this->belongsTo(Prescription::class);
    }

    public function service(): BelongsTo
    {
        return $this->belongsTo(Service::class);
    }

    public function billedInvoice(): BelongsTo
    {
        return $this->belongsTo(Invoice::class, 'billed_invoice_id');
    }

    public function handedOverBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'handed_over_by');
    }

    public function notCollectedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'not_collected_by');
    }

    public function lineTotal(): int
    {
        if (! $this->supplied_by_clinic) {
            return 0;
        }

        return (int) $this->quantity * (int) $this->unit_price;
    }
}
