<?php

namespace App\Models;

use App\Traits\Auditable;
use Illuminate\Database\Eloquent\Model;

class Service extends Model
{
    use Auditable;

    protected $fillable = [
        'code',
        'name',
        'category',
        'default_price',
        'is_active',
    ];

    protected function casts(): array
    {
        return [
            'default_price' => 'integer',
            'is_active' => 'boolean',
        ];
    }
}
