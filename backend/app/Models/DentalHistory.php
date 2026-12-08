<?php

namespace App\Models;

use App\Traits\Auditable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class DentalHistory extends Model
{
    use Auditable;

    protected $fillable = [
        'patient_id',
        'last_dental_visit',
        'chief_complaint_at_registration',
        'previous_treatments',
        'habits',
        'notes',
        'updated_by',
    ];

    protected function casts(): array
    {
        return [
            'last_dental_visit' => 'date:Y-m-d',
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
