<?php

namespace App\Models;

use App\Traits\Auditable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class InsuranceProvider extends Model
{
    use Auditable;

    public const SUBMISSION_METHODS = [
        'email',
        'portal',
        'hand_delivery',
        'other',
    ];

    /**
     * Columns that appear on the public website and require Next.js revalidation when changed.
     */
    public const PUBLIC_SITE_FIELDS = [
        'name',
        'is_active',
        'logo_media_id',
        'show_on_website',
        'website_order',
    ];

    protected $fillable = [
        'name',
        'contact',
        'notes',
        'is_active',
        'covers_consultation',
        'default_copay_percent',
        'covers_medicines',
        'requires_signed_form',
        'claim_submission_method',
        'claim_email',
        'portal_url',
        'payment_terms_days',
        'claim_notes',
    ];

    protected function casts(): array
    {
        return [
            'is_active' => 'boolean',
            'covers_consultation' => 'boolean',
            'default_copay_percent' => 'integer',
            'covers_medicines' => 'boolean',
            'requires_signed_form' => 'boolean',
            'payment_terms_days' => 'integer',
            'show_on_website' => 'boolean',
            'website_order' => 'integer',
        ];
    }

    public function serviceRules(): HasMany
    {
        return $this->hasMany(InsurerServiceRule::class);
    }

    public function patientInsurances(): HasMany
    {
        return $this->hasMany(PatientInsurance::class);
    }
}
