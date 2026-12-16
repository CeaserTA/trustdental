<?php

namespace App\Enums;

enum Role: string
{
    case Admin = 'admin';
    case Dentist = 'dentist';
    case Receptionist = 'receptionist';
    case Accountant = 'accountant';

    public function canViewBilling(): bool
    {
        return in_array($this, [self::Admin, self::Receptionist, self::Accountant], true);
    }

    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
