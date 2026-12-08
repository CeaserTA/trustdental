<?php

namespace App\Models;

use App\Traits\Auditable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class MedicalHistory extends Model
{
    use Auditable;

    protected $fillable = [
        'patient_id',
        'allergies',
        'current_medications',
        'chronic_conditions',
        'previous_surgeries',
        'is_pregnant',
        'smoker',
        'other_notes',
        'updated_by',
    ];

    protected function casts(): array
    {
        return [
            'is_pregnant' => 'boolean',
            'smoker' => 'boolean',
        ];
    }

    public function patient(): BelongsTo
    {
        return $this->belongsTo(Patient::class);
    }

    public function updatedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'updated_by');
    }
}
