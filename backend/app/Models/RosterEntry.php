<?php

namespace App\Models;

use App\Traits\Auditable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class RosterEntry extends Model
{
    use Auditable;

    protected $fillable = [
        'user_id',
        'date',
        'shift_template_id',
        'is_full_day',
        'custom_start_time',
        'custom_end_time',
    ];

    protected function casts(): array
    {
        return [
            'date' => 'date:Y-m-d',
            'is_full_day' => 'boolean',
        ];
    }

    public function dentist(): BelongsTo
    {
        return $this->belongsTo(User::class, 'user_id');
    }

    public function shiftTemplate(): BelongsTo
    {
        return $this->belongsTo(ShiftTemplate::class);
    }
}
