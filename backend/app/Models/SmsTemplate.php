<?php

namespace App\Models;

use App\Traits\Auditable;
use Illuminate\Database\Eloquent\Model;

class SmsTemplate extends Model
{
    use Auditable;

    public const EVENT_TYPES = ['confirmation', 'reminder', 'payment_reminder', 'follow_up', 'manual'];

    protected $fillable = [
        'name',
        'event_type',
        'body',
        'is_active',
    ];

    protected function casts(): array
    {
        return [
            'is_active' => 'boolean',
        ];
    }
}
