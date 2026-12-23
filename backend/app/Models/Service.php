<?php

namespace App\Models;

use App\Traits\Auditable;
use Illuminate\Database\Eloquent\Model;

class Service extends Model
{
    use Auditable;

    public const TYPE_SERVICE = 'service';
    public const TYPE_MEDICINE = 'medicine';
    public const TYPE_CONSULTATION = 'consultation';

    public const ITEM_TYPES = [
        self::TYPE_SERVICE,
        self::TYPE_MEDICINE,
        self::TYPE_CONSULTATION,
    ];

    protected $fillable = [
        'code',
        'name',
        'category',
        'item_type',
        'strength',
        'unit',
        'default_price',
        'is_active',
        'out_of_stock',
    ];

    protected function casts(): array
    {
        return [
            'default_price' => 'integer',
            'is_active' => 'boolean',
            'out_of_stock' => 'boolean',
            'show_on_website' => 'boolean',
        ];
    }

    protected static function booted(): void
    {
        static::saving(function (Service $service) {
            if (($service->item_type ?? self::TYPE_SERVICE) !== self::TYPE_SERVICE) {
                $service->show_on_website = false;
            }
        });
    }
}
