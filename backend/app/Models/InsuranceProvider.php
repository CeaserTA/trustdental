<?php

namespace App\Models;

use App\Traits\Auditable;
use Illuminate\Database\Eloquent\Model;

class InsuranceProvider extends Model
{
    use Auditable;

    protected $fillable = [
        'name',
        'contact',
        'notes',
        'is_active',
        'covers_consultation',
    ];

    protected function casts(): array
    {
        return [
            'is_active' => 'boolean',
            'covers_consultation' => 'boolean',
        ];
    }
}
