<?php

namespace App\Models;

use App\Traits\Auditable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\SoftDeletes;

class PatientFile extends Model
{
    use SoftDeletes, Auditable;

    public const CATEGORIES = ['xray', 'photo', 'document', 'consent', 'other'];

    public const RECEPTIONIST_CATEGORIES = ['document', 'consent', 'other'];

    protected $fillable = [
        'patient_id',
        'visit_id',
        'category',
        'disk',
        'storage_path',
        'original_name',
        'mime_type',
        'size',
        'uploaded_by',
        'description',
    ];

    protected function casts(): array
    {
        return [
            'size' => 'integer',
        ];
    }

    public function patient(): BelongsTo
    {
        return $this->belongsTo(Patient::class);
    }

    public function visit(): BelongsTo
    {
        return $this->belongsTo(Visit::class);
    }

    public function uploadedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'uploaded_by');
    }
}
