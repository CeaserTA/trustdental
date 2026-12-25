<?php

namespace App\Services;

use App\Enums\Role;
use App\Models\Patient;
use App\Models\Setting;
use App\Rules\UgandaPhone;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

class PatientSummaryService
{
    public const CLINIC_ZONE = 'Africa/Kampala';
    public const UPCOMING_STATUSES = ['scheduled', 'confirmed', 'checked_in'];
    private const CACHE_TTL_SECONDS = 60;

    public static function clearCache(): void
    {
        foreach (Role::cases() as $role) {
            Cache::forget("patients:summary:{$role->value}");
        }
        PatientInsightsService::clearCache();
    }

    public function recallMonths(): int
    {
        return max(1, (int) (Setting::getAllAsClinicArray()['recall_months'] ?? 6));
    }

    /**
     * Month boundaries in Africa/Kampala converted to the DB/app timezone for created_at comparison.
     *
     * @return array{this_start: string, this_end: string, last_start: string, last_end: string}
     */
    public function monthBounds(?CarbonImmutable $now = null): array
    {
        $appTz = (string) config('app.timezone', 'UTC');
        $clinicNow = ($now ?? CarbonImmutable::now(self::CLINIC_ZONE))->setTimezone(self::CLINIC_ZONE);

        $thisStart = $clinicNow->startOfMonth();
        $thisEnd = $clinicNow->endOfMonth();
        $lastStart = $thisStart->subMonth()->startOfMonth();
        $lastEnd = $thisStart->subSecond();

        return [
            'this_start' => $thisStart->setTimezone($appTz)->toDateTimeString(),
            'this_end' => $thisEnd->setTimezone($appTz)->toDateTimeString(),
            'last_start' => $lastStart->setTimezone($appTz)->toDateTimeString(),
            'last_end' => $lastEnd->setTimezone($appTz)->toDateTimeString(),
        ];
    }

    public function recallCutoff(?CarbonImmutable $now = null): string
    {
        $clinicNow = ($now ?? CarbonImmutable::now(self::CLINIC_ZONE))->setTimezone(self::CLINIC_ZONE);
        $appTz = (string) config('app.timezone', 'UTC');

        return $clinicNow->subMonths($this->recallMonths())->setTimezone($appTz)->toDateTimeString();
    }

    public function upcomingNowWall(?CarbonImmutable $now = null): string
    {
        // Appointment starts_at stores Kampala wall-clock time.
        return ($now ?? CarbonImmutable::now(self::CLINIC_ZONE))
            ->setTimezone(self::CLINIC_ZONE)
            ->toDateTimeString();
    }

    /**
     * Apply the exact same SQL predicates used by summary() to a Patient query builder.
     */
    public function applyListFilters(Builder $query, Role $role, array $filters): void
    {
        $balance = $filters['balance'] ?? null;
        if ($role->canViewBilling()) {
            if ($balance === 'gt0' || $balance === 'outstanding') {
                $query->whereExists(function ($sub) {
                    $sub->selectRaw('1')
                        ->from('invoices')
                        ->whereColumn('invoices.patient_id', 'patients.id')
                        ->whereNull('invoices.deleted_at')
                        ->where('invoices.status', '!=', 'void')
                        ->where('invoices.balance', '>', 0);
                });
            } elseif ($balance === 'clear') {
                $query->whereNotExists(function ($sub) {
                    $sub->selectRaw('1')
                        ->from('invoices')
                        ->whereColumn('invoices.patient_id', 'patients.id')
                        ->whereNull('invoices.deleted_at')
                        ->where('invoices.status', '!=', 'void')
                        ->where('invoices.balance', '>', 0);
                });
            }
        }

        if (($filters['registered'] ?? null) === 'this_month') {
            $bounds = $this->monthBounds();
            $query->whereBetween('patients.created_at', [$bounds['this_start'], $bounds['this_end']]);
        }

        if ($role !== Role::Accountant && ($filters['recall'] ?? null) === 'due') {
            $cutoff = $this->recallCutoff();
            $query->whereIn('patients.id', function ($sub) use ($cutoff) {
                $sub->select('visits.patient_id')
                    ->from('visits')
                    ->whereNull('visits.deleted_at')
                    ->groupBy('visits.patient_id')
                    ->havingRaw('MAX(visits.visited_at) < ?', [$cutoff]);
            });
        }

        if ($role !== Role::Accountant && ($filters['upcoming'] ?? null) === 'none') {
            $nowWall = $this->upcomingNowWall();
            $query->whereNotExists(function ($sub) use ($nowWall) {
                $sub->selectRaw('1')
                    ->from('appointments')
                    ->whereColumn('appointments.patient_id', 'patients.id')
                    ->whereNull('appointments.deleted_at')
                    ->whereIn('appointments.status', self::UPCOMING_STATUSES)
                    ->where('appointments.starts_at', '>=', $nowWall);
            });
        }

        if ($role !== Role::Dentist) {
            $insurance = $filters['insurance'] ?? null;
            if ($insurance === 'insured') {
                $query->whereExists(function ($sub) {
                    $sub->selectRaw('1')
                        ->from('patient_insurances')
                        ->join('insurance_providers', 'insurance_providers.id', '=', 'patient_insurances.insurance_provider_id')
                        ->whereColumn('patient_insurances.patient_id', 'patients.id')
                        ->where('patient_insurances.is_active', true)
                        ->where('insurance_providers.is_active', true);
                });
            } elseif ($insurance === 'self_pay') {
                $query->whereNotExists(function ($sub) {
                    $sub->selectRaw('1')
                        ->from('patient_insurances')
                        ->join('insurance_providers', 'insurance_providers.id', '=', 'patient_insurances.insurance_provider_id')
                        ->whereColumn('patient_insurances.patient_id', 'patients.id')
                        ->where('patient_insurances.is_active', true)
                        ->where('insurance_providers.is_active', true);
                });
            }
        }

        // Existing last_visit filter (30d / 6m)
        $lastVisit = $filters['last_visit'] ?? null;
        if ($role !== Role::Accountant && in_array($lastVisit, ['30d', '6m'], true)) {
            $clinicNow = CarbonImmutable::now(self::CLINIC_ZONE);
            $appTz = (string) config('app.timezone', 'UTC');
            $since = ($lastVisit === '30d' ? $clinicNow->subDays(30) : $clinicNow->subMonths(6))
                ->setTimezone($appTz)
                ->toDateTimeString();

            $query->whereExists(function ($sub) use ($since) {
                $sub->selectRaw('1')
                    ->from('visits')
                    ->whereColumn('visits.patient_id', 'patients.id')
                    ->whereNull('visits.deleted_at')
                    ->where('visits.visited_at', '>=', $since);
            });
        }
    }

    /**
     * Role-scoped summary tiles + breakdown computed purely via DB aggregates and cached 60s per role.
     */
    public function summaryForRole(Role $role): array
    {
        return Cache::remember("patients:summary:{$role->value}", self::CACHE_TTL_SECONDS, function () use ($role) {
            return $this->computeSummary($role);
        });
    }

    private function computeSummary(Role $role): array
    {
        $bounds = $this->monthBounds();
        $totalPatients = (int) DB::table('patients')->whereNull('deleted_at')->count();
        $registeredThisMonth = (int) DB::table('patients')
            ->whereNull('deleted_at')
            ->whereBetween('created_at', [$bounds['this_start'], $bounds['this_end']])
            ->count();
        $registeredLastMonth = (int) DB::table('patients')
            ->whereNull('deleted_at')
            ->whereBetween('created_at', [$bounds['last_start'], $bounds['last_end']])
            ->count();

        $tiles = [
            'total_patients' => $totalPatients,
            'registered_this_month' => $registeredThisMonth,
            'registered_last_month' => $registeredLastMonth,
        ];

        $breakdown = [];

        // Balances & insurance (Admin, Receptionist, Accountant — NEVER Dentist)
        if ($role !== Role::Dentist) {
            $balanceRow = DB::table('invoices')
                ->join('patients', 'patients.id', '=', 'invoices.patient_id')
                ->whereNull('patients.deleted_at')
                ->whereNull('invoices.deleted_at')
                ->where('invoices.status', '!=', 'void')
                ->where('invoices.balance', '>', 0)
                ->selectRaw('COUNT(DISTINCT invoices.patient_id) AS patient_count, COALESCE(SUM(invoices.balance), 0) AS total_balance')
                ->first();

            $tiles['with_outstanding_balance'] = (int) ($balanceRow->patient_count ?? 0);
            $tiles['outstanding_balance_total'] = (int) ($balanceRow->total_balance ?? 0);

            $insuredCount = (int) DB::table('patient_insurances')
                ->join('patients', 'patients.id', '=', 'patient_insurances.patient_id')
                ->join('insurance_providers', 'insurance_providers.id', '=', 'patient_insurances.insurance_provider_id')
                ->whereNull('patients.deleted_at')
                ->where('patient_insurances.is_active', true)
                ->where('insurance_providers.is_active', true)
                ->distinct('patient_insurances.patient_id')
                ->count('patient_insurances.patient_id');

            $tiles['insured_count'] = $insuredCount;
            $tiles['self_pay_count'] = max(0, $totalPatients - $insuredCount);

            $breakdown['insurance'] = $this->computeInsuranceBreakdown($totalPatients, $insuredCount);
        }

        // Clinical-adjacent & demographic counts (Admin, Receptionist, Dentist — NEVER Accountant)
        if ($role !== Role::Accountant) {
            $recallMonths = $this->recallMonths();
            $cutoff = $this->recallCutoff();

            $dueForRecall = (int) DB::table(function ($sub) use ($cutoff) {
                $sub->select('visits.patient_id')
                    ->from('visits')
                    ->join('patients', 'patients.id', '=', 'visits.patient_id')
                    ->whereNull('patients.deleted_at')
                    ->whereNull('visits.deleted_at')
                    ->groupBy('visits.patient_id')
                    ->havingRaw('MAX(visits.visited_at) < ?', [$cutoff]);
            }, 'recall_due')->count();

            $nowWall = $this->upcomingNowWall();
            $noUpcoming = (int) DB::table('patients')
                ->whereNull('patients.deleted_at')
                ->whereNotExists(function ($sub) use ($nowWall) {
                    $sub->selectRaw('1')
                        ->from('appointments')
                        ->whereColumn('appointments.patient_id', 'patients.id')
                        ->whereNull('appointments.deleted_at')
                        ->whereIn('appointments.status', self::UPCOMING_STATUSES)
                        ->where('appointments.starts_at', '>=', $nowWall);
                })
                ->count();

            $tiles['recall_months'] = $recallMonths;
            $tiles['due_for_recall'] = $dueForRecall;
            $tiles['no_upcoming_appointment'] = $noUpcoming;

            $breakdown['age_groups'] = $this->computeAgeGroups();
            $breakdown['gender'] = $this->computeGenderBreakdown();
            $breakdown['registration_source'] = $this->computeRegistrationSourceBreakdown();
        }

        return [
            'tiles' => $tiles,
            'breakdown' => $breakdown,
        ];
    }

    private function computeAgeGroups(): array
    {
        $today = CarbonImmutable::now(self::CLINIC_ZONE)->toDateString();

        $row = DB::table('patients')
            ->whereNull('deleted_at')
            ->selectRaw("
                SUM(CASE WHEN date_of_birth IS NULL THEN 1 ELSE 0 END) AS not_recorded,
                SUM(CASE WHEN date_of_birth IS NOT NULL AND TIMESTAMPDIFF(YEAR, date_of_birth, ?) BETWEEN 0 AND 12 THEN 1 ELSE 0 END) AS g_0_12,
                SUM(CASE WHEN date_of_birth IS NOT NULL AND TIMESTAMPDIFF(YEAR, date_of_birth, ?) BETWEEN 13 AND 17 THEN 1 ELSE 0 END) AS g_13_17,
                SUM(CASE WHEN date_of_birth IS NOT NULL AND TIMESTAMPDIFF(YEAR, date_of_birth, ?) BETWEEN 18 AND 59 THEN 1 ELSE 0 END) AS g_18_59,
                SUM(CASE WHEN date_of_birth IS NOT NULL AND TIMESTAMPDIFF(YEAR, date_of_birth, ?) >= 60 THEN 1 ELSE 0 END) AS g_60_plus
            ", [$today, $today, $today, $today])
            ->first();

        return [
            ['label' => '0–12', 'count' => (int) ($row->g_0_12 ?? 0)],
            ['label' => '13–17', 'count' => (int) ($row->g_13_17 ?? 0)],
            ['label' => '18–59', 'count' => (int) ($row->g_18_59 ?? 0)],
            ['label' => '60+', 'count' => (int) ($row->g_60_plus ?? 0)],
            ['label' => 'Not recorded', 'count' => (int) ($row->not_recorded ?? 0)],
        ];
    }

    private function computeGenderBreakdown(): array
    {
        $rows = DB::table('patients')
            ->whereNull('deleted_at')
            ->selectRaw('gender, COUNT(*) AS total')
            ->groupBy('gender')
            ->pluck('total', 'gender');

        return [
            ['label' => 'Female', 'count' => (int) ($rows['female'] ?? 0)],
            ['label' => 'Male', 'count' => (int) ($rows['male'] ?? 0)],
            ['label' => 'Other', 'count' => (int) ($rows['other'] ?? 0)],
        ];
    }

    /**
     * Shared active insurance aggregation (reused by both Patients summary and Admin dashboard analytics).
     *
     * @return array{
     *   total_patients: int,
     *   insured_count: int,
     *   self_pay_count: int,
     *   insurers: array<int, array{label: string, count: int}>
     * }
     */
    public function insuranceMix(int $topLimit = 5): array
    {
        $totalPatients = (int) DB::table('patients')->whereNull('deleted_at')->count();
        $insuredCount = (int) DB::table('patient_insurances')
            ->join('patients', 'patients.id', '=', 'patient_insurances.patient_id')
            ->join('insurance_providers', 'insurance_providers.id', '=', 'patient_insurances.insurance_provider_id')
            ->whereNull('patients.deleted_at')
            ->where('patient_insurances.is_active', true)
            ->where('insurance_providers.is_active', true)
            ->distinct('patient_insurances.patient_id')
            ->count('patient_insurances.patient_id');

        $selfPayCount = max(0, $totalPatients - $insuredCount);

        return [
            'total_patients' => $totalPatients,
            'insured_count' => $insuredCount,
            'self_pay_count' => $selfPayCount,
            'insurers' => $this->computeInsuranceBreakdown($totalPatients, $insuredCount, $topLimit),
        ];
    }

    private function computeInsuranceBreakdown(int $totalPatients, int $insuredCount, int $topLimit = 5): array
    {
        $providers = DB::table('patient_insurances')
            ->join('patients', 'patients.id', '=', 'patient_insurances.patient_id')
            ->join('insurance_providers', 'insurance_providers.id', '=', 'patient_insurances.insurance_provider_id')
            ->whereNull('patients.deleted_at')
            ->where('patient_insurances.is_active', true)
            ->where('insurance_providers.is_active', true)
            ->selectRaw('insurance_providers.id, insurance_providers.name, COUNT(DISTINCT patient_insurances.patient_id) AS patient_count')
            ->groupBy('insurance_providers.id', 'insurance_providers.name')
            ->orderByDesc('patient_count')
            ->orderBy('insurance_providers.name')
            ->get();

        $top = $providers->take($topLimit);
        $topIds = $top->pluck('id')->all();

        $items = $top->map(fn ($p) => [
            'label' => $p->name,
            'count' => (int) $p->patient_count,
        ])->values()->all();

        $otherInsuredCount = 0;
        if ($providers->count() > $topLimit) {
            $otherInsuredCount = (int) DB::table('patient_insurances')
                ->join('patients', 'patients.id', '=', 'patient_insurances.patient_id')
                ->join('insurance_providers', 'insurance_providers.id', '=', 'patient_insurances.insurance_provider_id')
                ->whereNull('patients.deleted_at')
                ->where('patient_insurances.is_active', true)
                ->where('insurance_providers.is_active', true)
                ->whereNotIn('patient_insurances.insurance_provider_id', $topIds)
                ->whereNotExists(function ($sub) use ($topIds) {
                    $sub->selectRaw('1')
                        ->from('patient_insurances AS pi2')
                        ->join('insurance_providers AS ip2', 'ip2.id', '=', 'pi2.insurance_provider_id')
                        ->whereColumn('pi2.patient_id', 'patient_insurances.patient_id')
                        ->where('pi2.is_active', true)
                        ->where('ip2.is_active', true)
                        ->whereIn('pi2.insurance_provider_id', $topIds);
                })
                ->distinct('patient_insurances.patient_id')
                ->count('patient_insurances.patient_id');
        }

        $items[] = ['label' => 'Other', 'count' => $otherInsuredCount];
        $items[] = ['label' => 'Self-pay', 'count' => max(0, $totalPatients - $insuredCount)];

        return $items;
    }

    private function computeRegistrationSourceBreakdown(): array
    {
        $rows = DB::table('patients')
            ->whereNull('deleted_at')
            ->selectRaw('registration_source, COUNT(*) AS total')
            ->groupBy('registration_source')
            ->pluck('total', 'registration_source');

        return [
            ['label' => 'Walk-in', 'count' => (int) ($rows['walk_in'] ?? 0)],
            ['label' => 'Website', 'count' => (int) ($rows['website'] ?? 0)],
            ['label' => 'Other', 'count' => (int) ($rows['other'] ?? 0)],
        ];
    }

    /**
     * Read-only Admin data quality report: lists invalid phone numbers and possible duplicates.
     * Never modifies or merges any patient records.
     */
    public function dataQualityReport(): array
    {
        $patients = Patient::query()
            ->select(['id', 'patient_number', 'first_name', 'last_name', 'phone', 'date_of_birth'])
            ->orderBy('id')
            ->get();

        $invalidPhones = [];
        $byNormalizedPhone = [];
        $byFullName = [];

        foreach ($patients as $p) {
            if (! UgandaPhone::isValid($p->phone)) {
                $invalidPhones[] = [
                    'id' => $p->id,
                    'patient_number' => $p->patient_number,
                    'full_name' => $p->full_name,
                    'phone' => $p->phone,
                ];
            } else {
                $norm = UgandaPhone::normalize($p->phone);
                if ($norm !== null) {
                    $byNormalizedPhone[$norm][] = $p;
                }
            }

            $nameKey = strtolower(trim($p->first_name).' '.trim($p->last_name));
            if ($nameKey !== '') {
                $byFullName[$nameKey][] = $p;
            }
        }

        $seenPairs = [];
        $possibleDuplicates = [];

        foreach ($byNormalizedPhone as $normPhone => $group) {
            if (count($group) < 2) {
                continue;
            }
            for ($i = 0; $i < count($group); $i++) {
                for ($j = $i + 1; $j < count($group); $j++) {
                    $a = $group[$i];
                    $b = $group[$j];
                    $pairKey = min($a->id, $b->id).':'.max($a->id, $b->id);
                    if (isset($seenPairs[$pairKey])) {
                        continue;
                    }
                    $seenPairs[$pairKey] = true;
                    $similar = self::namesAreSimilar($a->first_name, $a->last_name, $b->first_name, $b->last_name);
                    $possibleDuplicates[] = [
                        'reason' => $similar ? 'Same phone number and similar name' : 'Same phone number',
                        'patients' => [
                            ['id' => $a->id, 'patient_number' => $a->patient_number, 'full_name' => $a->full_name, 'phone' => $a->phone],
                            ['id' => $b->id, 'patient_number' => $b->patient_number, 'full_name' => $b->full_name, 'phone' => $b->phone],
                        ],
                    ];
                }
            }
        }

        foreach ($byFullName as $group) {
            if (count($group) < 2) {
                continue;
            }
            for ($i = 0; $i < count($group); $i++) {
                for ($j = $i + 1; $j < count($group); $j++) {
                    $a = $group[$i];
                    $b = $group[$j];
                    $pairKey = min($a->id, $b->id).':'.max($a->id, $b->id);
                    if (isset($seenPairs[$pairKey])) {
                        continue;
                    }
                    $seenPairs[$pairKey] = true;
                    $possibleDuplicates[] = [
                        'reason' => 'Matching full name',
                        'patients' => [
                            ['id' => $a->id, 'patient_number' => $a->patient_number, 'full_name' => $a->full_name, 'phone' => $a->phone],
                            ['id' => $b->id, 'patient_number' => $b->patient_number, 'full_name' => $b->full_name, 'phone' => $b->phone],
                        ],
                    ];
                }
            }
        }

        return [
            'invalid_phones' => $invalidPhones,
            'possible_duplicates' => $possibleDuplicates,
        ];
    }

    public static function namesAreSimilar(string $firstA, string $lastA, string $firstB, string $lastB): bool
    {
        $fA = strtolower(trim($firstA));
        $lA = strtolower(trim($lastA));
        $fB = strtolower(trim($firstB));
        $lB = strtolower(trim($lastB));

        if (($fA === '' && $lA === '') || ($fB === '' && $lB === '')) {
            return false;
        }

        // Exact or swapped match
        if (($fA === $fB && $lA === $lB) || ($fA === $lB && $lA === $fB)) {
            return true;
        }

        $partClose = static function (string $x, string $y): bool {
            if ($x === '' || $y === '') {
                return false;
            }
            if ($x === $y || str_contains($x, $y) || str_contains($y, $x)) {
                return true;
            }
            return levenshtein($x, $y) <= 2;
        };

        return ($partClose($fA, $fB) && ($lA === '' || $lB === '' || $partClose($lA, $lB)))
            || ($partClose($lA, $lB) && ($fA === '' || $fB === '' || $partClose($fA, $fB)));
    }
}
