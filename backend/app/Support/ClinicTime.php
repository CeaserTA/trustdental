<?php

namespace App\Support;

use Carbon\CarbonImmutable;

class ClinicTime
{
    public const ZONE = 'Africa/Kampala';

    public static function now(): CarbonImmutable
    {
        return CarbonImmutable::now(self::ZONE);
    }

    /**
     * Today's calendar date and boundaries in Africa/Kampala, plus the equivalent
     * UTC boundaries for querying UTC-stored timestamp columns (e.g. payments.paid_at,
     * patients.created_at, invoices.issued_at).
     *
     * @return array{
     *   now: CarbonImmutable,
     *   date: string,
     *   start_kampala: CarbonImmutable,
     *   end_kampala: CarbonImmutable,
     *   start_utc: CarbonImmutable,
     *   end_utc: CarbonImmutable,
     *   month_start_date: string,
     *   month_start_utc: CarbonImmutable,
     *   week_start_date: string,
     *   week_start_utc: CarbonImmutable,
     * }
     */
    public static function today(): array
    {
        $now = self::now();
        $startKampala = $now->startOfDay();
        $endKampala = $now->endOfDay();
        $monthStartKampala = $now->startOfMonth()->startOfDay();
        $weekStartKampala = $now->startOfWeek()->startOfDay();

        return [
            'now' => $now,
            'date' => $now->toDateString(),
            'start_kampala' => $startKampala,
            'end_kampala' => $endKampala,
            'start_utc' => $startKampala->setTimezone('UTC'),
            'end_utc' => $endKampala->setTimezone('UTC'),
            'month_start_date' => $monthStartKampala->toDateString(),
            'month_start_utc' => $monthStartKampala->setTimezone('UTC'),
            'week_start_date' => $weekStartKampala->toDateString(),
            'week_start_utc' => $weekStartKampala->setTimezone('UTC'),
        ];
    }

    /**
     * Convert a Kampala calendar date range [fromDate, toDate] (YYYY-MM-DD) into
     * UTC start/end timestamps for querying UTC-stored columns.
     *
     * @return array{0: CarbonImmutable, 1: CarbonImmutable}
     */
    public static function rangeBoundsUtc(string $fromDate, string $toDate): array
    {
        $start = CarbonImmutable::parse($fromDate, self::ZONE)->startOfDay()->setTimezone('UTC');
        $end = CarbonImmutable::parse($toDate, self::ZONE)->endOfDay()->setTimezone('UTC');

        return [$start, $end];
    }
}
