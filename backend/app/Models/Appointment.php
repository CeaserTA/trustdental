<?php

namespace App\Models;

use App\Traits\Auditable;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Database\Eloquent\SoftDeletes;

class Appointment extends Model
{
    use HasFactory, SoftDeletes, Auditable;

    public const STATUSES = [
        'scheduled',
        'confirmed',
        'checked_in',
        'in_progress',
        'completed',
        'cancelled',
        'no_show',
    ];

    public const INACTIVE_STATUSES = [
        'cancelled',
        'no_show',
    ];

    protected $fillable = [
        'patient_id',
        'dentist_id',
        'starts_at',
        'ends_at',
        'status',
        'is_walk_in',
        'reason',
        'notes',
        'created_by',
        'override_reason',
        'overridden_by',
    ];

    protected function casts(): array
    {
        return [
            'starts_at' => 'datetime',
            'ends_at' => 'datetime',
            'is_walk_in' => 'boolean',
        ];
    }

    public function patient(): BelongsTo
    {
        return $this->belongsTo(Patient::class);
    }

    public function dentist(): BelongsTo
    {
        return $this->belongsTo(User::class, 'dentist_id');
    }

    public function createdBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function overriddenBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'overridden_by');
    }

    public function visit(): HasOne
    {
        return $this->hasOne(Visit::class)->ofMany(
            ['id' => 'max'],
            fn ($query) => $query->where('status', '!=', Visit::STATUS_CANCELLED),
        );
    }
}
