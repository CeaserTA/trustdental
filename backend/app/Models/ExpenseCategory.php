<?php

namespace App\Models;

use App\Traits\Auditable;
use Illuminate\Database\Eloquent\Model;

class ExpenseCategory extends Model
{
    use Auditable;

    protected static bool $isFinancialAudit = true;

    protected $fillable = ['name'];
}
