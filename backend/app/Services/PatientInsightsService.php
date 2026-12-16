<?php

namespace App\Services;

use App\Enums\Role;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

class PatientInsightsService
{
    public const CLINIC_ZONE = 'Africa/Kampala';
    public const RANGES = ['30d', '3m', '12m', 'all'];
    public const GRANULARITIES = ['weekly', 'monthly'];
    private const CACHE_TTL_SECONDS = 60;
    private const MAX_ALL_TIME_MONTHS = 36;

    public static function clearCache(): void
    {
        Cache::forever('patients:insights:version', (int) Cache::get('patients:insights:version', 1) + 1);
    }

    /**
     * Offset in minutes from DB/app timezone to Africa/Kampala (+03:00).
     * Uganda has no DST, so DATE_ADD(created_at, INTERVAL ? MINUTE) works on all shared MariaDB hosts
     * without requiring MySQL/MariaDB timezone tables for CONVERT_TZ.
     */
    public function kampalaOffsetMinutes(): int
    {
        $appTz = (string) config('app.timezone', 'UTC');
        $kampalaOffset = CarbonImmutable::now(self::CLINIC_ZONE)->offset;
        $appOffset = CarbonImmutable::now($appTz)->offset;

        return (int) round(($kampalaOffset - $appOffset) / 60);
    }

    public function resolveGranularity(string $range, ?string $requested): string
    {
        return match ($range) {
            '30d' => 'weekly',
            '3m' => $requested === 'monthly' ? 'monthly' : 'weekly',
            default => 'monthly', // 12m, all
        };
    }

    public function insightsForRole(Role $role, string $range = '12m', ?string $granularity = null): array
    {
        $resolvedGranularity = $this->resolveGranularity($range, $granularity);
        $version = (int) Cache::get('patients:insights:version', 1);
        $cacheKey = "patients:insights:v{$version}:{$role->value}:{$range}:{$resolvedGranularity}";

        return Cache::remember($cacheKey, self::CACHE_TTL_SECONDS, function () use ($range, $resolvedGranularity) {
            return $this->computeInsights($range, $resolvedGranularity);
        });
    }

    private function computeInsights(string $range, string $granularity): array
    {
        $now = CarbonImmutable::now(self::CLINIC_ZONE);
        $offsetMins = $this->kampalaOffsetMinutes();
        $kampalaExpr = "DATE_ADD(patients.created_at, INTERVAL {$offsetMins} MINUTE)";

        [$periods, $rangeStartClinic, $rangeEndClinic] = $this->buildPeriods($range, $granularity, $now, $kampalaExpr);

        $appTz = (string) config('app.timezone', 'UTC');
        $rangeStartDb = $rangeStartClinic->setTimezone($appTz)->toDateTimeString();
        $rangeEndDb = $rangeEndClinic->setTimezone($appTz)->toDateTimeString();

        // 1. New patients over time & Registration source grouped by period in Kampala timezone
        if ($granularity === 'weekly') {
            $periodSql = "DATE(DATE_SUB({$kampalaExpr}, INTERVAL WEEKDAY({$kampalaExpr}) DAY))";
        } else {
            $periodSql = "DATE_FORMAT({$kampalaExpr}, '%Y-%m-01')";
        }

        $grouped = DB::table('patients')
            ->whereNull('deleted_at')
            ->whereBetween('created_at', [$rangeStartDb, $rangeEndDb])
            ->selectRaw("
                {$periodSql} AS period_start,
                COUNT(*) AS total_count,
                SUM(CASE WHEN registration_source = 'walk_in' THEN 1 ELSE 0 END) AS walk_in_count,
                SUM(CASE WHEN registration_source = 'website' THEN 1 ELSE 0 END) AS website_count,
                SUM(CASE WHEN registration_source NOT IN ('walk_in', 'website') THEN 1 ELSE 0 END) AS other_count
            ")
            ->groupByRaw($periodSql)
            ->get()
            ->keyBy('period_start');

        $newPatients = [];
        $sourceSeriesAll = [];
        $totalWalkIn = 0;
        $totalWebsite = 0;
        $totalOther = 0;

        foreach ($periods as $p) {
            $row = $grouped->get($p['period_start']);
            $count = (int) ($row->total_count ?? 0);
            $walkIn = (int) ($row->walk_in_count ?? 0);
            $website = (int) ($row->website_count ?? 0);
            $other = (int) ($row->other_count ?? 0);

            $totalWalkIn += $walkIn;
            $totalWebsite += $website;
            $totalOther += $other;

            $newPatients[] = [
                'period_start' => $p['period_start'],
                'label' => $p['label'],
                'count' => $count,
            ];

            $sourceSeriesAll[] = [
                'period_start' => $p['period_start'],
                'label' => $p['label'],
                'walk_in' => $walkIn,
                'website' => $website,
                'other' => $other,
            ];
        }

        $previousPeriodCount = count($newPatients) >= 2
            ? $newPatients[count($newPatients) - 2]['count']
            : 0;

        // Registration source chart shows last 6 periods; totals cover the entire selected range
        $sourceLastSix = array_slice($sourceSeriesAll, -6);
        $sourceTotal = $totalWalkIn + $totalWebsite + $totalOther;
        $pct = static fn (int $n, int $tot): int => $tot > 0 ? (int) round(($n / $tot) * 100) : 0;

        // 2. Age distribution snapshot (current patient base, NOT affected by range)
        $todayKampala = $now->toDateString();
        $ageRow = DB::table('patients')
            ->whereNull('deleted_at')
            ->selectRaw("
                SUM(CASE WHEN date_of_birth IS NULL THEN 1 ELSE 0 END) AS not_recorded,
                SUM(CASE WHEN date_of_birth IS NOT NULL AND TIMESTAMPDIFF(YEAR, date_of_birth, ?) BETWEEN 0 AND 12 THEN 1 ELSE 0 END) AS g_0_12,
                SUM(CASE WHEN date_of_birth IS NOT NULL AND TIMESTAMPDIFF(YEAR, date_of_birth, ?) BETWEEN 13 AND 17 THEN 1 ELSE 0 END) AS g_13_17,
                SUM(CASE WHEN date_of_birth IS NOT NULL AND TIMESTAMPDIFF(YEAR, date_of_birth, ?) BETWEEN 18 AND 59 THEN 1 ELSE 0 END) AS g_18_59,
                SUM(CASE WHEN date_of_birth IS NOT NULL AND TIMESTAMPDIFF(YEAR, date_of_birth, ?) >= 60 THEN 1 ELSE 0 END) AS g_60_plus
            ", [$todayKampala, $todayKampala, $todayKampala, $todayKampala])
            ->first();

        $ageDistribution = [
            ['key' => '0-12', 'label' => '0–12', 'count' => (int) ($ageRow->g_0_12 ?? 0)],
            ['key' => '13-17', 'label' => '13–17', 'count' => (int) ($ageRow->g_13_17 ?? 0)],
            ['key' => '18-59', 'label' => '18–59', 'count' => (int) ($ageRow->g_18_59 ?? 0)],
            ['key' => '60+', 'label' => '60+', 'count' => (int) ($ageRow->g_60_plus ?? 0)],
            ['key' => 'not_recorded', 'label' => 'Not recorded', 'count' => (int) ($ageRow->not_recorded ?? 0)],
        ];

        // 3. Gender snapshot (current patient base, NOT affected by range)
        $genderRow = DB::table('patients')
            ->whereNull('deleted_at')
            ->selectRaw("
                SUM(CASE WHEN gender = 'female' THEN 1 ELSE 0 END) AS female_count,
                SUM(CASE WHEN gender = 'male' THEN 1 ELSE 0 END) AS male_count,
                SUM(CASE WHEN gender IS NULL OR gender NOT IN ('female', 'male') THEN 1 ELSE 0 END) AS not_recorded_count
            ")
            ->first();

        $female = (int) ($genderRow->female_count ?? 0);
        $male = (int) ($genderRow->male_count ?? 0);
        $notRecordedGender = (int) ($genderRow->not_recorded_count ?? 0);

        return [
            'range' => $range,
            'granularity' => $granularity,
            'range_start' => $rangeStartClinic->toDateString(),
            'range_end' => $rangeEndClinic->toDateString(),
            'new_patients' => [
                'series' => $newPatients,
                'previous_period_count' => $previousPeriodCount,
                'total_in_range' => $sourceTotal,
            ],
            'registration_source' => [
                'series' => $sourceLastSix,
                'totals' => [
                    'walk_in' => $totalWalkIn,
                    'website' => $totalWebsite,
                    'other' => $totalOther,
                    'total' => $sourceTotal,
                ],
                'percentages' => [
                    'walk_in' => $pct($totalWalkIn, $sourceTotal),
                    'website' => $pct($totalWebsite, $sourceTotal),
                    'other' => $pct($totalOther, $sourceTotal),
                ],
            ],
            'age_distribution' => $ageDistribution,
            'gender' => [
                'female' => $female,
                'male' => $male,
                'not_recorded' => $notRecordedGender,
                'total' => $female + $male + $notRecordedGender,
            ],
        ];
    }

    /**
     * Build zero-filled period definitions and exact Kampala range bounds.
     *
     * @return array{0: array<int, array{period_start: string, label: string}>, 1: CarbonImmutable, 2: CarbonImmutable}
     */
    private function buildPeriods(string $range, string $granularity, CarbonImmutable $now, string $kampalaExpr): array
    {
        $endClinic = $now->endOfDay();

        if ($granularity === 'weekly') {
            $currentMonday = $now->startOfWeek(CarbonImmutable::MONDAY)->startOfDay();
            $weeksBack = $range === '30d' ? 4 : 12; // 5 weeks for 30d, 13 weeks for 3m
            $startMonday = $currentMonday->subWeeks($weeksBack);

            $periods = [];
            for ($cursor = $startMonday; $cursor->lte($currentMonday); $cursor = $cursor->addWeek()) {
                $periods[] = [
                    'period_start' => $cursor->toDateString(),
                    'label' => $cursor->format('j M'),
                ];
            }

            return [$periods, $startMonday, $endClinic];
        }

        // Monthly granularity
        $currentMonth = $now->startOfMonth()->startOfDay();

        if ($range === '3m') {
            $startMonth = $currentMonth->subMonths(2);
        } elseif ($range === '12m') {
            $startMonth = $currentMonth->subMonths(11);
        } else {
            // 'all': from earliest patient month, capped at MAX_ALL_TIME_MONTHS (36)
            $earliest = DB::table('patients')
                ->whereNull('deleted_at')
                ->selectRaw("MIN({$kampalaExpr}) AS min_created")
                ->value('min_created');

            $minAllowed = $currentMonth->subMonths(self::MAX_ALL_TIME_MONTHS - 1);
            if ($earliest) {
                $earliestMonth = CarbonImmutable::parse($earliest, self::CLINIC_ZONE)->startOfMonth()->startOfDay();
                $startMonth = $earliestMonth->lt($minAllowed) ? $minAllowed : $earliestMonth;
            } else {
                $startMonth = $currentMonth->subMonths(11);
            }
        }

        $spansMultipleYears = $startMonth->year !== $currentMonth->year && $range === 'all';
        $periods = [];
        for ($cursor = $startMonth; $cursor->lte($currentMonth); $cursor = $cursor->addMonth()) {
            $periods[] = [
                'period_start' => $cursor->toDateString(),
                'label' => $spansMultipleYears ? $cursor->format("M 'y") : $cursor->format('M'),
            ];
        }

        return [$periods, $startMonth, $endClinic];
    }

    /**
     * Apply insights "View list" filters to a Patient query builder using the exact same SQL predicates.
     */
    public function applyInsightsFilters(Builder $query, Role $role, array $filters): void
    {
        $appTz = (string) config('app.timezone', 'UTC');

        if (! empty($filters['registered_from'])) {
            $from = CarbonImmutable::parse((string) $filters['registered_from'], self::CLINIC_ZONE)
                ->startOfDay()
                ->setTimezone($appTz)
                ->toDateTimeString();
            $query->where('patients.created_at', '>=', $from);
        }

        if (! empty($filters['registered_to'])) {
            $to = CarbonImmutable::parse((string) $filters['registered_to'], self::CLINIC_ZONE)
                ->endOfDay()
                ->setTimezone($appTz)
                ->toDateTimeString();
            $query->where('patients.created_at', '<=', $to);
        }

        $source = $filters['registration_source'] ?? null;
        if ($role !== Role::Accountant && in_array($source, ['walk_in', 'website', 'other'], true)) {
            if ($source === 'other') {
                $query->whereNotIn('patients.registration_source', ['walk_in', 'website']);
            } else {
                $query->where('patients.registration_source', $source);
            }
        }

        $rawAgeGroup = $filters['age_group'] ?? null;
        $ageGroup = is_string($rawAgeGroup) && trim($rawAgeGroup) === '60' ? '60+' : $rawAgeGroup;
        if ($role !== Role::Accountant && in_array($ageGroup, ['0-12', '13-17', '18-59', '60+', 'not_recorded'], true)) {
            $todayKampala = CarbonImmutable::now(self::CLINIC_ZONE)->toDateString();
            if ($ageGroup === 'not_recorded') {
                $query->whereNull('patients.date_of_birth');
            } elseif ($ageGroup === '0-12') {
                $query->whereNotNull('patients.date_of_birth')
                    ->whereRaw('TIMESTAMPDIFF(YEAR, patients.date_of_birth, ?) BETWEEN 0 AND 12', [$todayKampala]);
            } elseif ($ageGroup === '13-17') {
                $query->whereNotNull('patients.date_of_birth')
                    ->whereRaw('TIMESTAMPDIFF(YEAR, patients.date_of_birth, ?) BETWEEN 13 AND 17', [$todayKampala]);
            } elseif ($ageGroup === '18-59') {
                $query->whereNotNull('patients.date_of_birth')
                    ->whereRaw('TIMESTAMPDIFF(YEAR, patients.date_of_birth, ?) BETWEEN 18 AND 59', [$todayKampala]);
            } elseif ($ageGroup === '60+') {
                $query->whereNotNull('patients.date_of_birth')
                    ->whereRaw('TIMESTAMPDIFF(YEAR, patients.date_of_birth, ?) >= 60', [$todayKampala]);
            }
        }

        $gender = $filters['gender'] ?? null;
        if ($role !== Role::Accountant && in_array($gender, ['female', 'male', 'not_recorded'], true)) {
            if ($gender === 'not_recorded') {
                $query->where(function ($q) {
                    $q->whereNull('patients.gender')
                        ->orWhereNotIn('patients.gender', ['female', 'male']);
                });
            } else {
                $query->where('patients.gender', $gender);
            }
        }
    }
}
