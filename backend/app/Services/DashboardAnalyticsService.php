<?php

namespace App\Services;

use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

class DashboardAnalyticsService
{
    public const CLINIC_ZONE = 'Africa/Kampala';
    public const RANGES = ['this_month', 'last_month', '3m', '12m'];
    private const CACHE_TTL_SECONDS = 60;

    public function __construct(private readonly PatientSummaryService $patientSummary) {}

    public static function clearCache(): void
    {
        Cache::forever('dashboard:analytics:version', (int) Cache::get('dashboard:analytics:version', 1) + 1);
    }

    /**
     * Offset in minutes from app/DB timezone to Africa/Kampala (+03:00).
     * Uses fixed +03:00 offset via DATE_ADD instead of CONVERT_TZ for shared-hosting portability.
     */
    public function kampalaOffsetMinutes(): int
    {
        $appTz = (string) config('app.timezone', 'UTC');
        $kampalaOffset = CarbonImmutable::now(self::CLINIC_ZONE)->offset;
        $appOffset = CarbonImmutable::now($appTz)->offset;

        return (int) round(($kampalaOffset - $appOffset) / 60);
    }

    public function forRange(string $range = 'this_month'): array
    {
        $version = (int) Cache::get('dashboard:analytics:version', 1);
        $cacheKey = "dashboard:analytics:v{$version}:{$range}";

        return Cache::remember($cacheKey, self::CACHE_TTL_SECONDS, function () use ($range) {
            return $this->compute($range);
        });
    }

    private function compute(string $range): array
    {
        $now = CarbonImmutable::now(self::CLINIC_ZONE);
        [$rangeStart, $rangeEnd, $outcomeGranularity] = $this->resolveRange($range, $now);

        return [
            'range' => $range,
            'range_start' => $rangeStart->toDateString(),
            'range_end' => $rangeEnd->toDateString(),
            'revenue_expenses' => $this->computeRevenueVsExpenses($now),
            'appointment_outcomes' => $this->computeAppointmentOutcomes($rangeStart, $rangeEnd, $outcomeGranularity),
            'revenue_by_service' => $this->computeRevenueByService($rangeStart, $rangeEnd),
            'insurance_mix' => $this->computeInsuranceMix(),
        ];
    }

    /**
     * @return array{0: CarbonImmutable, 1: CarbonImmutable, 2: 'weekly'|'monthly'}
     */
    private function resolveRange(string $range, CarbonImmutable $now): array
    {
        return match ($range) {
            'last_month' => [
                $now->startOfMonth()->subMonth()->startOfDay(),
                $now->startOfMonth()->subDay()->endOfDay(),
                'weekly',
            ],
            '3m' => [
                $now->startOfMonth()->subMonths(2)->startOfDay(),
                $now->endOfDay(),
                'weekly',
            ],
            '12m' => [
                $now->startOfMonth()->subMonths(11)->startOfDay(),
                $now->endOfDay(),
                'monthly',
            ],
            default => [ // this_month
                $now->startOfMonth()->startOfDay(),
                $now->endOfDay(),
                'weekly',
            ],
        };
    }

    /**
     * Chart (a): Always the last 6 calendar months including the current month in Africa/Kampala.
     * Revenue = sum of non-reversed payments by paid_at (including insurance payments).
     * Expenses = sum of non-deleted expenses by expense_date.
     */
    private function computeRevenueVsExpenses(CarbonImmutable $now): array
    {
        $offsetMins = $this->kampalaOffsetMinutes();
        $appTz = (string) config('app.timezone', 'UTC');

        $currentMonth = $now->startOfMonth()->startOfDay();
        $startMonth = $currentMonth->subMonths(5);
        $endMonth = $now->endOfMonth()->endOfDay();

        $startDb = $startMonth->setTimezone($appTz)->toDateTimeString();
        $endDb = $endMonth->setTimezone($appTz)->toDateTimeString();
        $paidKampalaExpr = "DATE_ADD(payments.paid_at, INTERVAL {$offsetMins} MINUTE)";
        $monthSql = "DATE_FORMAT({$paidKampalaExpr}, '%Y-%m-01')";

        $revenueByMonth = DB::table('payments')
            ->join('invoices', 'invoices.id', '=', 'payments.invoice_id')
            ->whereNull('invoices.deleted_at')
            ->where('invoices.status', '!=', 'void')
            ->whereNull('payments.reversed_payment_id')
            ->where('payments.amount', '>', 0)
            ->whereNotExists(function ($sub) {
                $sub->selectRaw('1')
                    ->from('payments AS rev')
                    ->whereColumn('rev.reversed_payment_id', 'payments.id');
            })
            ->whereBetween('payments.paid_at', [$startDb, $endDb])
            ->selectRaw("{$monthSql} AS period_start, COALESCE(SUM(payments.amount), 0) AS total_revenue")
            ->groupByRaw($monthSql)
            ->pluck('total_revenue', 'period_start');

        $expensesByMonth = DB::table('expenses')
            ->whereNull('deleted_at')
            ->whereBetween('expense_date', [$startMonth->toDateString(), $endMonth->toDateString()])
            ->selectRaw("DATE_FORMAT(expense_date, '%Y-%m-01') AS period_start, COALESCE(SUM(amount), 0) AS total_expenses")
            ->groupByRaw("DATE_FORMAT(expense_date, '%Y-%m-01')")
            ->pluck('total_expenses', 'period_start');

        $series = [];
        for ($cursor = $startMonth; $cursor->lte($currentMonth); $cursor = $cursor->addMonth()) {
            $key = $cursor->toDateString();
            $series[] = [
                'period_start' => $key,
                'label' => $cursor->format('M'),
                'revenue' => (int) ($revenueByMonth[$key] ?? 0),
                'expenses' => (int) ($expensesByMonth[$key] ?? 0),
            ];
        }

        $latest = $series[count($series) - 1] ?? ['revenue' => 0, 'expenses' => 0];

        return [
            'from' => $startMonth->toDateString(),
            'to' => $now->toDateString(),
            'series' => $series,
            'current_month_revenue' => $latest['revenue'],
            'current_month_expenses' => $latest['expenses'],
            'current_month_net' => $latest['revenue'] - $latest['expenses'],
        ];
    }

    /**
     * Chart (b): Appointments by outcome (completed, cancelled, no_show) in the selected range.
     * Note: appointments.starts_at stores Kampala wall-clock time directly.
     */
    private function computeAppointmentOutcomes(
        CarbonImmutable $rangeStart,
        CarbonImmutable $rangeEnd,
        string $granularity
    ): array {
        $startWall = $rangeStart->toDateTimeString();
        $endWall = $rangeEnd->toDateTimeString();

        if ($granularity === 'weekly') {
            $periodSql = 'DATE(DATE_SUB(appointments.starts_at, INTERVAL WEEKDAY(appointments.starts_at) DAY))';
            $firstPeriod = $rangeStart->startOfWeek(CarbonImmutable::MONDAY)->startOfDay();
            $lastPeriod = $rangeEnd->startOfWeek(CarbonImmutable::MONDAY)->startOfDay();
        } else {
            $periodSql = "DATE_FORMAT(appointments.starts_at, '%Y-%m-01')";
            $firstPeriod = $rangeStart->startOfMonth()->startOfDay();
            $lastPeriod = $rangeEnd->startOfMonth()->startOfDay();
        }

        $grouped = DB::table('appointments')
            ->whereNull('deleted_at')
            ->whereIn('status', ['completed', 'cancelled', 'no_show'])
            ->whereBetween('starts_at', [$startWall, $endWall])
            ->selectRaw("
                {$periodSql} AS period_start,
                SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed_count,
                SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) AS cancelled_count,
                SUM(CASE WHEN status = 'no_show' THEN 1 ELSE 0 END) AS no_show_count
            ")
            ->groupByRaw($periodSql)
            ->get()
            ->keyBy('period_start');

        $series = [];
        $totCompleted = 0;
        $totCancelled = 0;
        $totNoShow = 0;
        $weekIndex = 1;

        for (
            $cursor = $firstPeriod;
            $cursor->lte($lastPeriod);
            $cursor = $granularity === 'weekly' ? $cursor->addWeek() : $cursor->addMonth()
        ) {
            $key = $cursor->toDateString();
            $row = $grouped->get($key);
            $completed = (int) ($row->completed_count ?? 0);
            $cancelled = (int) ($row->cancelled_count ?? 0);
            $noShow = (int) ($row->no_show_count ?? 0);

            $totCompleted += $completed;
            $totCancelled += $cancelled;
            $totNoShow += $noShow;

            $series[] = [
                'period_start' => $key,
                'label' => $granularity === 'weekly' ? "W{$weekIndex}" : $cursor->format('M'),
                'completed' => $completed,
                'cancelled' => $cancelled,
                'no_show' => $noShow,
            ];
            $weekIndex++;
        }

        $totalOutcomes = $totCompleted + $totCancelled + $totNoShow;
        $noShowRate = $totalOutcomes > 0
            ? round(($totNoShow / $totalOutcomes) * 100, 1)
            : null;

        return [
            'granularity' => $granularity,
            'from' => $rangeStart->toDateString(),
            'to' => $rangeEnd->toDateString(),
            'series' => $series,
            'totals' => [
                'completed' => $totCompleted,
                'cancelled' => $totCancelled,
                'no_show' => $totNoShow,
                'total' => $totalOutcomes,
            ],
            'no_show_rate' => $noShowRate,
        ];
    }

    /**
     * Chart (c): Top 6 services by billed amount (invoice items less proportional invoice discount)
     * for non-void, non-draft invoices issued in the selected range.
     */
    private function computeRevenueByService(CarbonImmutable $rangeStart, CarbonImmutable $rangeEnd): array
    {
        $appTz = (string) config('app.timezone', 'UTC');
        $startDb = $rangeStart->setTimezone($appTz)->toDateTimeString();
        $endDb = $rangeEnd->setTimezone($appTz)->toDateTimeString();

        $baseLines = DB::table('invoice_items')
            ->join('invoices', 'invoices.id', '=', 'invoice_items.invoice_id')
            ->leftJoin('services', 'services.id', '=', 'invoice_items.service_id')
            ->whereNull('invoices.deleted_at')
            ->whereNotIn('invoices.status', ['void', 'draft', 'abandoned'])
            ->whereBetween('invoices.issued_at', [$startDb, $endDb])
            ->selectRaw("
                CASE
                    WHEN invoices.invoice_type = 'consultation' OR services.item_type = 'consultation' THEN 'Consultation'
                    WHEN services.item_type = 'medicine' THEN 'Medicines'
                    ELSE COALESCE(services.name, invoice_items.description)
                END AS service_name,
                CASE
                    WHEN invoices.subtotal > 0 AND invoices.discount_amount > 0
                    THEN invoice_items.line_total - (invoice_items.line_total * invoices.discount_amount / invoices.subtotal)
                    ELSE invoice_items.line_total
                END AS net_line
            ");

        $rows = DB::query()
            ->fromSub($baseLines, 'billed_lines')
            ->selectRaw('service_name, ROUND(SUM(net_line)) AS billed_amount')
            ->groupBy('service_name')
            ->orderByDesc('billed_amount')
            ->orderBy('service_name')
            ->limit(6)
            ->get();

        return [
            'from' => $rangeStart->toDateString(),
            'to' => $rangeEnd->toDateString(),
            'items' => $rows->map(fn ($r) => [
                'service' => (string) $r->service_name,
                'amount' => (int) $r->billed_amount,
            ])->values()->all(),
        ];
    }

    /**
     * Chart (d): Current patients insurance mix, reusing PatientSummaryService::insuranceMix(4).
     */
    private function computeInsuranceMix(): array
    {
        $mix = $this->patientSummary->insuranceMix(4);
        $insuredPct = $mix['total_patients'] > 0
            ? (int) round(($mix['insured_count'] / $mix['total_patients']) * 100)
            : 0;

        return [
            'total_patients' => $mix['total_patients'],
            'insured_count' => $mix['insured_count'],
            'self_pay_count' => $mix['self_pay_count'],
            'insured_pct' => $insuredPct,
            'insurers' => $mix['insurers'],
        ];
    }
}
