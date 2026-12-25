<?php

namespace App\Models;

use App\Traits\Auditable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class InsurerServiceRule extends Model
{
    use Auditable;

    public const COVERAGE_COVERED = 'covered';
    public const COVERAGE_EXCLUDED = 'excluded';

    public const COVERAGES = [
        self::COVERAGE_COVERED,
        self::COVERAGE_EXCLUDED,
    ];

    protected $fillable = [
        'insurance_provider_id',
        'service_id',
        'category',
        'coverage',
        'requires_preauth',
        'notes',
    ];

    protected function casts(): array
    {
        return [
            'requires_preauth' => 'boolean',
        ];
    }

    public function provider(): BelongsTo
    {
        return $this->belongsTo(InsuranceProvider::class, 'insurance_provider_id');
    }

    public function service(): BelongsTo
    {
        return $this->belongsTo(Service::class);
    }
}
