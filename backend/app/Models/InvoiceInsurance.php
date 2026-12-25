<?php

namespace App\Models;

use App\Traits\Auditable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class InvoiceInsurance extends Model
{
    use Auditable;

    protected static bool $isFinancialAudit = true;

    protected $table = 'invoice_insurance';

    public const MODE_COMPUTED = 'computed';
    public const MODE_MANUAL = 'manual';

    protected $fillable = [
        'invoice_id',
        'patient_insurance_id',
        'insurance_provider_id',
        'provider_name',
        'member_number',
        'policy_number',
        'scheme_name',
        'employer_name',
        'principal_name',
        'principal_member_number',
        'relationship_to_principal',
        'copay_percent',
        'mode',
        'manual_reason',
        'created_by',
    ];

    protected function casts(): array
    {
        return [
            'copay_percent' => 'integer',
        ];
    }

    public function invoice(): BelongsTo
    {
        return $this->belongsTo(Invoice::class);
    }

    public function patientInsurance(): BelongsTo
    {
        return $this->belongsTo(PatientInsurance::class);
    }

    public function provider(): BelongsTo
    {
        return $this->belongsTo(InsuranceProvider::class, 'insurance_provider_id');
    }

    public function createdBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    /**
     * Create or replace an immutable snapshot row on an invoice from a PatientInsurance policy
     * (or fallback provider details for manual overrides).
     */
    public static function recordSnapshot(
        Invoice $invoice,
        ?PatientInsurance $policy,
        User $actor,
        string $mode = self::MODE_COMPUTED,
        ?int $copayPercent = null,
        ?string $manualReason = null,
        ?string $fallbackProviderName = null,
        ?int $fallbackProviderId = null
    ): self {
        if ($policy && ! $policy->relationLoaded('provider')) {
            $policy->load('provider');
        }

        $providerName = $policy?->provider?->name ?? $fallbackProviderName ?? $invoice->insurance_provider_name ?? 'Insurance';

        return self::updateOrCreate(
            ['invoice_id' => $invoice->id],
            [
                'patient_insurance_id' => $policy?->id,
                'insurance_provider_id' => $policy?->insurance_provider_id ?? $fallbackProviderId,
                'provider_name' => $providerName,
                'member_number' => $policy?->member_number ?: null,
                'policy_number' => $policy?->policy_number ?: null,
                'scheme_name' => $policy?->scheme_name ?: null,
                'employer_name' => $policy?->employer_name ?: null,
                'principal_name' => $policy?->principal_name ?: null,
                'principal_member_number' => $policy?->principal_member_number ?: null,
                'relationship_to_principal' => $policy?->relationship_to_principal ?? PatientInsurance::REL_SELF,
                'copay_percent' => $copayPercent,
                'mode' => $mode,
                'manual_reason' => $manualReason,
                'created_by' => $actor->id,
            ]
        );
    }
}
