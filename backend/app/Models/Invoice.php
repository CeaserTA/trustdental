<?php

namespace App\Models;

use App\Traits\Auditable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Database\Eloquent\SoftDeletes;

class Invoice extends Model
{
    use SoftDeletes, Auditable;

    protected static bool $isFinancialAudit = true;

    public const STATUS_DRAFT = 'draft';
    public const STATUS_ISSUED = 'issued';
    public const STATUS_PARTIALLY_PAID = 'partially_paid';
    public const STATUS_PAID = 'paid';
    public const STATUS_ABANDONED = 'abandoned';
    public const STATUS_VOID = 'void';

    public const STATUSES = [
        self::STATUS_DRAFT,
        self::STATUS_ISSUED,
        self::STATUS_PARTIALLY_PAID,
        self::STATUS_PAID,
        self::STATUS_ABANDONED,
        self::STATUS_VOID,
    ];

    public const TYPE_GENERAL = 'general';
    public const TYPE_CONSULTATION = 'consultation';
    public const TYPE_TREATMENT = 'treatment';

    public const TYPES = [
        self::TYPE_GENERAL,
        self::TYPE_CONSULTATION,
        self::TYPE_TREATMENT,
    ];

    protected $fillable = [
        'invoice_number',
        'patient_id',
        'visit_id',
        'invoice_type',
        'issued_at',
        'due_date',
        'subtotal',
        'discount_amount',
        'discount_reason',
        'insurance_amount',
        'insurance_provider_name',
        'insurance_provider_id',
        'patient_insurance_id',
        'total',
        'amount_paid',
        'balance',
        'status',
        'void_reason',
        'created_by',
    ];

    protected function casts(): array
    {
        return [
            'issued_at' => 'datetime',
            'due_date' => 'date:Y-m-d',
            'subtotal' => 'integer',
            'discount_amount' => 'integer',
            'insurance_amount' => 'integer',
            'total' => 'integer',
            'amount_paid' => 'integer',
            'balance' => 'integer',
        ];
    }

    public function patient(): BelongsTo
    {
        return $this->belongsTo(Patient::class);
    }

    public function visit(): BelongsTo
    {
        return $this->belongsTo(Visit::class);
    }

    public function items(): HasMany
    {
        return $this->hasMany(InvoiceItem::class);
    }

    public function payments(): HasMany
    {
        return $this->hasMany(Payment::class);
    }

    public function createdBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function insuranceProvider(): BelongsTo
    {
        return $this->belongsTo(InsuranceProvider::class, 'insurance_provider_id');
    }

    public function patientInsurance(): BelongsTo
    {
        return $this->belongsTo(PatientInsurance::class, 'patient_insurance_id');
    }

    public function insuranceSnapshot(): HasOne
    {
        return $this->hasOne(InvoiceInsurance::class, 'invoice_id');
    }
}
