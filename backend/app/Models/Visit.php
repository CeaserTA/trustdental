<?php

namespace App\Models;

use App\Traits\Auditable;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\SoftDeletes;

class Visit extends Model
{
    use HasFactory, SoftDeletes, Auditable;

    protected $fillable = [
        'patient_id',
        'appointment_id',
        'dentist_id',
        'visited_at',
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
}
