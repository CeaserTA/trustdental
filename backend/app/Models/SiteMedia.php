<?php

namespace App\Models;

use App\Traits\Auditable;
use Illuminate\Database\Eloquent\Model;

class SiteMedia extends Model
{
    use Auditable;

    protected $fillable = ['original_name', 'stored_path', 'mime_type', 'size', 'width', 'height', 'alt_text', 'uploaded_by'];
}
