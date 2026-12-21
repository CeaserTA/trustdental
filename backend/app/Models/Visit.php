<?php

namespace App\Models;

use App\Traits\Auditable;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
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

    public const STATUS_WAITING_FOR_DOCTOR = 'waiting_for_doctor';
    public const STATUS_WITH_DOCTOR = 'with_doctor';
    public const STATUS_READY_FOR_BILLING = 'ready_for_billing';
    public const STATUS_AWAITING_PAYMENT = 'awaiting_payment';
    public const STATUS_AWAITING_MEDICINE = 'awaiting_medicine';
    public const STATUS_COMPLETED = 'completed';
    public const STATUS_LEFT_WITHOUT_BEING_SEEN = 'left_without_being_seen';
    public const STATUS_CANCELLED = 'cancelled';

    public const STATUSES = [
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
        self::STATUS_WAITING_FOR_DOCTOR,
        self::STATUS_WITH_DOCTOR,
    ];

    public const SOURCE_APPOINTMENT = 'appointment';
    public const SOURCE_WALK_IN = 'walk_in';

    protected $fillable = [
        'patient_id',
        'appointment_id',
        'dentist_id',
        'status',
        'source',
        'previous_appointment_status',
        'visited_at',
        'checked_in_at',
        'started_at',
        'sent_to_billing_at',
        'completed_at',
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
            'visited_at' => 'datetime',
            'checked_in_at' => 'datetime',
            'started_at' => 'datetime',
            'sent_to_billing_at' => 'datetime',
            'completed_at' => 'datetime',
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
}
