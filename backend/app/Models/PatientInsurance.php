<?php

namespace App\Models;

use App\Support\ClinicTime;
use App\Traits\Auditable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Patient insurance policy record.
 *
 * Timestamp semantics:
 * - `verified_at`, `created_at`, `updated_at` are stored in UTC.
 * - `valid_from` and `valid_to` are calendar dates evaluated against Africa/Kampala today (ClinicTime).
 */
class PatientInsurance extends Model
{
    use Auditable;

    public const REL_SELF = 'self';
    public const REL_SPOUSE = 'spouse';
    public const REL_CHILD = 'child';
    public const REL_PARENT = 'parent';
    public const REL_OTHER = 'other';

    public const RELATIONSHIPS = [
        self::REL_SELF,
        self::REL_SPOUSE,
        self::REL_CHILD,
        self::REL_PARENT,
        self::REL_OTHER,
    ];

    public const VERIFICATION_UNVERIFIED = 'unverified';
    public const VERIFICATION_VERIFIED = 'verified';
    public const VERIFICATION_REJECTED = 'rejected';

    public const VERIFICATION_STATUSES = [
        self::VERIFICATION_UNVERIFIED,
        self::VERIFICATION_VERIFIED,
        self::VERIFICATION_REJECTED,
    ];

    /**
     * Fields that, if changed on an already-verified policy, reset verification_status to 'unverified'.
     */
    public const VERIFICATION_RESET_FIELDS = [
        'insurance_provider_id',
        'member_number',
        'valid_from',
        'valid_to',
        'relationship_to_principal',
        'principal_name',
        'principal_member_number',
    ];

    protected $fillable = [
        'patient_id',
        'insurance_provider_id',
        'member_number',
        'policy_number',
        'coverage_notes',
        'relationship_to_principal',
        'principal_name',
        'principal_member_number',
        'employer_name',
        'scheme_name',
        'valid_from',
        'valid_to',
        'copay_percent_override',
        'verification_status',
        'verified_by',
        'verified_at',
        'verification_note',
        'is_active',
    ];

    protected function casts(): array
    {
        return [
            'is_active' => 'boolean',
            'valid_from' => 'date:Y-m-d',
            'valid_to' => 'date:Y-m-d',
            'copay_percent_override' => 'integer',
            'verified_at' => 'datetime',
        ];
    }

    public function patient(): BelongsTo
    {
        return $this->belongsTo(Patient::class);
    }

    public function provider(): BelongsTo
    {
        return $this->belongsTo(InsuranceProvider::class, 'insurance_provider_id');
    }

    public function verifiedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'verified_by');
    }

    public function memberNumberMissing(): bool
    {
        return trim((string) $this->member_number) === '';
    }

    /**
     * Single source of truth for policy eligibility, evaluated in Africa/Kampala.
     *
     * @return array{eligible: bool, reason: ?string, message: ?string}
     */
    public function eligibility(?string $todayKampala = null): array
    {
        if (! $this->is_active) {
            return [
                'eligible' => false,
                'reason' => 'inactive_policy',
                'message' => 'This insurance policy is inactive.',
            ];
        }

        $provider = $this->relationLoaded('provider') ? $this->provider : $this->provider()->first();
        if (! $provider || ! $provider->is_active) {
            return [
                'eligible' => false,
                'reason' => 'inactive_provider',
                'message' => 'The insurance provider is inactive.',
            ];
        }

        if ($this->memberNumberMissing()) {
            return [
                'eligible' => false,
                'reason' => 'member_number_missing',
                'message' => 'Member number is missing.',
            ];
        }

        $status = $this->verification_status ?? self::VERIFICATION_UNVERIFIED;
        if ($status === self::VERIFICATION_REJECTED) {
            return [
                'eligible' => false,
                'reason' => 'rejected',
                'message' => 'Insurance verification was rejected.',
            ];
        }

        if ($status !== self::VERIFICATION_VERIFIED) {
            return [
                'eligible' => false,
                'reason' => 'unverified',
                'message' => 'This insurance policy has not been verified yet.',
            ];
        }

        $today = $todayKampala ?? ClinicTime::today()['date'];

        if ($this->valid_from !== null && $today < $this->valid_from->format('Y-m-d')) {
            return [
                'eligible' => false,
                'reason' => 'not_yet_valid',
                'message' => sprintf('Policy is not valid until %s.', $this->valid_from->format('Y-m-d')),
            ];
        }

        if ($this->valid_to !== null && $today > $this->valid_to->format('Y-m-d')) {
            return [
                'eligible' => false,
                'reason' => 'expired',
                'message' => sprintf('Policy expired on %s.', $this->valid_to->format('Y-m-d')),
            ];
        }

        return [
            'eligible' => true,
            'reason' => null,
            'message' => null,
        ];
    }

    public function isEligible(?string $todayKampala = null): bool
    {
        return $this->eligibility($todayKampala)['eligible'];
    }
}
