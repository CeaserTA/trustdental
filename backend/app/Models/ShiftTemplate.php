<?php

namespace App\Models;

use App\Traits\Auditable;
use Illuminate\Database\Eloquent\Model;

class ShiftTemplate extends Model
{
    use Auditable;

    protected $fillable = [
        'name',
        'start_time',
        'end_time',
    ];
}
