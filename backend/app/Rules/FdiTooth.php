<?php

namespace App\Rules;

use Closure;
use Illuminate\Contracts\Validation\ValidationRule;

/**
 * Validates optional FDI tooth numbers:
 * - Permanent dentition: 11-18, 21-28, 31-38, 41-48
 * - Primary dentition:   51-55, 61-65, 71-75, 81-85
 */
class FdiTooth implements ValidationRule
{
    public static function isValid(?string $value): bool
    {
        if ($value === null || trim($value) === '') {
            return true;
        }

        return (bool) preg_match('/^([1-4][1-8]|[5-8][1-5])$/', trim($value));
    }

    public function validate(string $attribute, mixed $value, Closure $fail): void
    {
        if ($value === null || trim((string) $value) === '') {
            return;
        }

        if (! self::isValid((string) $value)) {
            $fail('Enter a valid FDI tooth number (11–48 permanent or 51–85 primary).');
        }
    }
}
