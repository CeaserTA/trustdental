<?php

namespace App\Models;

use App\Traits\Auditable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * All timestamp columns (generated_at, signed_at, voided_at) are stored in UTC
 * and formatted in Africa/Kampala via App\Support\ClinicTime.
 */
class InsuranceVisitForm extends Model
{
    use Auditable;

    protected static bool $isFinancialAudit = true;

    public const STATUS_PENDING_SIGNATURE = 'pending_signature';
    public const STATUS_SIGNED = 'signed';
    public const STATUS_VOID = 'void';

    public const SIGNER_PATIENT = 'patient';
    public const SIGNER_GUARDIAN = 'guardian';

    protected $fillable = [
        'visit_id',
        'form_number',
        'patient_insurance_id',
        'status',
        'generated_by',
        'generated_at',
        'snapshot',
        'signed_at',
        'signer_type',
        'guardian_name',
        'guardian_relationship',
        'guardian_phone',
        'signature_received_by',
        'scan_path',
        'scan_mime',
        'scan_size',
        'void_reason',
        'voided_by',
        'voided_at',
    ];

    protected function casts(): array
    {
        return [
            'snapshot' => 'array',
            'generated_at' => 'datetime',
            'signed_at' => 'datetime',
            'voided_at' => 'datetime',
            'scan_size' => 'integer',
        ];
    }

    public function visit(): BelongsTo
    {
        return $this->belongsTo(Visit::class);
    }

    public function patientInsurance(): BelongsTo
    {
        return $this->belongsTo(PatientInsurance::class);
    }

    public function generatedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'generated_by');
    }

    public function signatureReceivedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'signature_received_by');
    }

    public function voidedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'voided_by');
    }
}
