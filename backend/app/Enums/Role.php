<?php

namespace App\Enums;

enum Role: string
{
    case Admin = 'admin';
    case Dentist = 'dentist';
    case Receptionist = 'receptionist';
    case Accountant = 'accountant';

    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
