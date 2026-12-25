<?php

namespace App\Models;

use App\Traits\Auditable;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Database\Eloquent\SoftDeletes;

/**
 * Timestamp storage convention:
 * - All timestamp columns on `visits` (checked_in_at, started_at, sent_to_billing_at,
 *   completed_at, left_at, visited_at) are stored in UTC (Laravel default) and converted
 *   to Africa/Kampala via App\Support\ClinicTime for display and "today" boundaries.
 * - `appointments.starts_at` and `ends_at` are stored as Africa/Kampala wall time; any
 *   comparison between them and a Visit timestamp must convert explicitly via ClinicTime.
 */
class Visit extends Model
{
    use HasFactory, SoftDeletes, Auditable;

    public const STATUS_AWAITING_CONSULTATION_FEE = 'awaiting_consultation_fee';
    public const STATUS_WAITING_FOR_DOCTOR = 'waiting_for_doctor';
    public const STATUS_WITH_DOCTOR = 'with_doctor';
    public const STATUS_READY_FOR_BILLING = 'ready_for_billing';
    public const STATUS_AWAITING_PAYMENT = 'awaiting_payment';
    public const STATUS_AWAITING_MEDICINE = 'awaiting_medicine';
    public const STATUS_COMPLETED = 'completed';
    public const STATUS_LEFT_WITHOUT_BEING_SEEN = 'left_without_being_seen';
    public const STATUS_CANCELLED = 'cancelled';

    public const STATUSES = [
        self::STATUS_AWAITING_CONSULTATION_FEE,
        self::STATUS_WAITING_FOR_DOCTOR,
        self::STATUS_WITH_DOCTOR,
        self::STATUS_READY_FOR_BILLING,
        self::STATUS_AWAITING_PAYMENT,
        self::STATUS_AWAITING_MEDICINE,
        self::STATUS_COMPLETED,
        self::STATUS_LEFT_WITHOUT_BEING_SEEN,
        self::STATUS_CANCELLED,
    ];

    public const TERMINAL_STATUSES = [
        self::STATUS_COMPLETED,
        self::STATUS_LEFT_WITHOUT_BEING_SEEN,
        self::STATUS_CANCELLED,
    ];

    public const ACTIVE_STATUSES = [
        self::STATUS_AWAITING_CONSULTATION_FEE,
        self::STATUS_WAITING_FOR_DOCTOR,
        self::STATUS_WITH_DOCTOR,
    ];

    public const CLEARED_PAYMENT = 'payment';
    public const CLEARED_INSURANCE = 'insurance';
    public const CLEARED_WAIVER = 'waiver';
    public const CLEARED_CREDIT = 'credit';
    public const CLEARED_NOT_REQUIRED = 'not_required';

    public const SOURCE_APPOINTMENT = 'appointment';
    public const SOURCE_WALK_IN = 'walk_in';

    protected $fillable = [
        'patient_id',
        'appointment_id',
        'dentist_id',
        'status',
        'consultation_required',
        'consultation_invoice_id',
        'consultation_cleared_via',
        'consultation_cleared_at',
        'consultation_cleared_by',
        'consultation_cleared_note',
        'patient_insurance_id',
        'insurance_card_seen_by',
        'insurance_card_seen_at',
        'needs_admin_review',
        'review_note',
        'review_resolved_at',
        'review_resolved_by',
        'credited_from_visit_id',
        'source',
        'previous_appointment_status',
        'visited_at',
        'checked_in_at',
        'started_at',
        'sent_to_billing_at',
        'billing_issued_at',
        'billing_issued_by',
        'completed_at',
        'closed_with_balance',
        'closed_with_balance_reason',
        'medicine_released_early_by',
        'medicine_released_early_reason',
        'returned_to_doctor_count',
        'left_at',
        'status_reason',
        'checked_in_by',
        'chief_complaint',
        'diagnosis',
        'treatment_notes',
        'teeth_treated',
        'follow_up_date',
    ];

    protected function casts(): array
    {
        return [
            'consultation_required' => 'boolean',
            'needs_admin_review' => 'boolean',
            'consultation_cleared_at' => 'datetime',
            'insurance_card_seen_at' => 'datetime',
            'review_resolved_at' => 'datetime',
            'visited_at' => 'datetime',
            'checked_in_at' => 'datetime',
            'started_at' => 'datetime',
            'sent_to_billing_at' => 'datetime',
            'billing_issued_at' => 'datetime',
            'completed_at' => 'datetime',
            'closed_with_balance' => 'boolean',
            'returned_to_doctor_count' => 'integer',
            'left_at' => 'datetime',
            'follow_up_date' => 'date:Y-m-d',
        ];
    }

    public function patient(): BelongsTo
    {
        return $this->belongsTo(Patient::class);
    }

    public function appointment(): BelongsTo
    {
        return $this->belongsTo(Appointment::class);
    }

    public function dentist(): BelongsTo
    {
        return $this->belongsTo(User::class, 'dentist_id');
    }

    public function checkedInBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'checked_in_by');
    }

    public function consultationInvoice(): BelongsTo
    {
        return $this->belongsTo(Invoice::class, 'consultation_invoice_id');
    }

    public function invoices(): HasMany
    {
        return $this->hasMany(Invoice::class, 'visit_id');
    }

    public function treatmentInvoice(): HasOne
    {
        return $this->hasOne(Invoice::class, 'visit_id')
            ->where('invoice_type', Invoice::TYPE_TREATMENT)
            ->where('status', '!=', Invoice::STATUS_VOID)
            ->latestOfMany();
    }

    public function billingIssuedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'billing_issued_by');
    }

    public function medicineReleasedEarlyBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'medicine_released_early_by');
    }

    public function consultationClearedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'consultation_cleared_by');
    }

    public function reviewResolvedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'review_resolved_by');
    }

    public function creditedFromVisit(): BelongsTo
    {
        return $this->belongsTo(Visit::class, 'credited_from_visit_id');
    }

    public function waiverRequests(): HasMany
    {
        return $this->hasMany(WaiverRequest::class);
    }

    public function pendingWaiverRequest(): HasOne
    {
        return $this->hasOne(WaiverRequest::class)
            ->where('status', WaiverRequest::STATUS_PENDING)
            ->latestOfMany();
    }

    public function visitServices(): HasMany
    {
        return $this->hasMany(VisitService::class)->orderBy('id');
    }

    public function prescription(): HasOne
    {
        return $this->hasOne(Prescription::class);
    }

    public function patientInsurance(): BelongsTo
    {
        return $this->belongsTo(PatientInsurance::class, 'patient_insurance_id');
    }

    public function insuranceCardSeenBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'insurance_card_seen_by');
    }

    public function insuranceVisitForms(): HasMany
    {
        return $this->hasMany(InsuranceVisitForm::class)->orderByDesc('id');
    }

    public function activeInsuranceVisitForm(): HasOne
    {
        return $this->hasOne(InsuranceVisitForm::class)
            ->where('status', '!=', InsuranceVisitForm::STATUS_VOID)
            ->latestOfMany();
    }
}
