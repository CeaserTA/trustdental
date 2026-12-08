<?php

namespace App\Models;

use App\Traits\Auditable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Payment extends Model
{
    use Auditable;

    protected static bool $isFinancialAudit = true;

    public const METHODS = ['cash', 'card', 'mobile_money', 'insurance', 'other'];

    protected $fillable = [
        'receipt_number',
        'invoice_id',
        'patient_id',
        'amount',
        'method',
        'reference',
        'paid_at',
        'received_by',
        'notes',
        'reversed_payment_id',
    ];

    protected function casts(): array
    {
        return [
            'amount' => 'integer',
            'paid_at' => 'datetime',
        ];
    }

    public function invoice(): BelongsTo
    {
        return $this->belongsTo(Invoice::class);
    }

    public function patient(): BelongsTo
    {
        return $this->belongsTo(Patient::class);
    }

    public function receivedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'received_by');
    }
}
