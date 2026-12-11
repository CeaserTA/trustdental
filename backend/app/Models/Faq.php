<?php

namespace App\Models;

use App\Traits\Auditable;
use Illuminate\Database\Eloquent\Model;

class Faq extends Model
{
    use Auditable;

    protected $fillable = ['question', 'answer', 'is_visible', 'display_order'];

    protected function casts(): array
    {
        return ['is_visible' => 'boolean', 'display_order' => 'integer'];
    }
}
