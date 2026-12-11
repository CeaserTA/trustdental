<?php

namespace App\Models;

use App\Traits\Auditable;
use Illuminate\Database\Eloquent\Model;

class DentistProfile extends Model
{
    use Auditable;

    protected $fillable = ['user_id', 'specialty', 'public_bio', 'photo_media_id', 'show_on_website', 'display_order'];

    protected function casts(): array
    {
        return ['show_on_website' => 'boolean', 'display_order' => 'integer'];
    }
}
