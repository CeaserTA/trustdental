<?php

namespace App\Rules;

use Closure;
use Illuminate\Contracts\Validation\ValidationRule;

/**
 * Validates Ugandan phone numbers:
 * - Only digits, spaces, hyphens, parentheses, and an optional leading '+' are allowed (no letters).
 * - Local format: 10 digits starting with 02, 03, 04, or 07 (e.g. 0784136204, 0784 136 204).
 * - International format: +256 (or 256) followed by 9 digits starting with 2, 3, 4, or 7 (e.g. +256 784 136 204).
 */
class UgandaPhone implements ValidationRule
{
    public function validate(string $attribute, mixed $value, Closure $fail): void
    {
        if (! is_string($value)) {
            $fail('Enter a valid Ugandan phone number (e.g. 0784 136 204 or +256 784 136 204).');
            return;
        }

        $trimmed = trim($value);
        if ($trimmed === '' || ! preg_match('/^\+?[\d\s()-]+$/', $trimmed)) {
            $fail('Enter a valid Ugandan phone number using digits only (e.g. 0784 136 204 or +256 784 136 204).');
            return;
        }

        $digits = preg_replace('/\D+/', '', $trimmed) ?? '';
        $isValidLocal = (bool) preg_match('/^0[2347]\d{8}$/', $digits);
        $isValidIntl = (bool) preg_match('/^256[2347]\d{8}$/', $digits);

        if (! $isValidLocal && ! $isValidIntl) {
            $fail('Enter a valid Ugandan phone number: 10 digits starting with 0 (e.g. 0784136204) or +256 followed by 9 digits (e.g. +256 784 136 204).');
        }
    }

    public static function isValid(?string $value): bool
    {
        if (! is_string($value)) {
            return false;
        }
        $trimmed = trim($value);
        if ($trimmed === '' || ! preg_match('/^\+?[\d\s()-]+$/', $trimmed)) {
            return false;
        }
        $digits = preg_replace('/\D+/', '', $trimmed) ?? '';

        return (bool) preg_match('/^(0|256)[2347]\d{8}$/', $digits);
    }

    /**
     * Normalize a valid Ugandan phone number to canonical +256XXXXXXXXX format.
     */
    public static function normalize(?string $value): ?string
    {
        if ($value === null) {
            return null;
        }
        $trimmed = trim($value);
        if ($trimmed === '') {
            return null;
        }
        if (! self::isValid($trimmed)) {
            return $trimmed;
        }
        $digits = preg_replace('/\D+/', '', $trimmed) ?? '';
        if (str_starts_with($digits, '0') && strlen($digits) === 10) {
            return '+256'.substr($digits, 1);
        }

        return '+'.$digits;
    }
}
