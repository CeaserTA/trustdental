<?php

namespace App\Services;

use App\Models\Appointment;
use App\Models\Setting;
use App\Models\User;
use Carbon\Carbon;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;
use Illuminate\Support\Facades\DB;

class AppointmentService
{
    public const CLINIC_ZONE = 'Africa/Kampala';

    public static function clinicIso(?CarbonInterface $value): ?string
    {
        return $value ? CarbonImmutable::parse($value->toDateTimeString(), self::CLINIC_ZONE)->toIso8601String() : null;
    }

    public static function calendarInput(string $value): Carbon
    {
        $wall = Carbon::parse($value, self::CLINIC_ZONE)->setTimezone(self::CLINIC_ZONE)->toDateTimeString();
        return Carbon::parse($wall, 'UTC');
    }

    public function withScheduleLock(array $dentistIds, callable $action): mixed
    {
        return DB::transaction(function () use ($dentistIds, $action) {
            User::whereKey(array_values(array_unique($dentistIds)))->orderBy('id')->lockForUpdate()->get(['id']);
            return $action();
        }, 3);
    }

    /**
     * Find any active (non-cancelled, non-no_show) appointment for the dentist overlapping [startsAt, endsAt).
     */
    public function findOverlap(
        int $dentistId,
        Carbon $startsAt,
        Carbon $endsAt,
        ?int $excludeAppointmentId = null,
        bool $lock = false
    ): ?Appointment {
        return Appointment::query()
            ->where('dentist_id', $dentistId)
            ->whereNotIn('status', Appointment::INACTIVE_STATUSES)
            ->when($excludeAppointmentId, fn ($q) => $q->where('id', '!=', $excludeAppointmentId))
            ->where('starts_at', '<', $endsAt)
            ->where('ends_at', '>', $startsAt)
            ->when($lock, fn ($query) => $query->lockForUpdate())
            ->orderBy('starts_at')
            ->first();
    }

    /**
     * Compute the next available slot for a dentist starting at or after $preferredStart,
     * respecting clinic working hours and the configured lunch break setting.
     *
     * @return array{starts_at: string, ends_at: string}
     */
    public function findNextFreeSlot(
        int $dentistId,
        Carbon $preferredStart,
        int $durationMinutes = 30,
        ?int $excludeAppointmentId = null
    ): array {
        $settings = Setting::getAllAsClinicArray();
        $lunchEnabled = ! empty($settings['lunch_break_enabled']);
        [$lunchStartH, $lunchStartM] = array_map('intval', explode(':', substr((string) ($settings['lunch_break_start'] ?? '13:00'), 0, 5)));
        [$lunchEndH, $lunchEndM] = array_map('intval', explode(':', substr((string) ($settings['lunch_break_end'] ?? '14:00'), 0, 5)));

        $candidate = $preferredStart->copy()->seconds(0);

        for ($dayOffset = 0; $dayOffset < 14; $dayOffset++) {
            $dayStart = $candidate->copy()->setTime(8, 0, 0);
            $lunchStart = $candidate->copy()->setTime($lunchStartH, $lunchStartM, 0);
            $lunchEnd = $candidate->copy()->setTime($lunchEndH, $lunchEndM, 0);
            $dayEnd = $candidate->copy()->setTime(17, 0, 0);

            if ($candidate->lt($dayStart)) {
                $candidate = $dayStart->copy();
            }

            $existing = Appointment::query()
                ->where('dentist_id', $dentistId)
                ->whereNotIn('status', Appointment::INACTIVE_STATUSES)
                ->when($excludeAppointmentId, fn ($q) => $q->where('id', '!=', $excludeAppointmentId))
                ->whereDate('starts_at', $candidate->toDateString())
                ->orderBy('starts_at')
                ->get(['starts_at', 'ends_at']);

            while ($candidate->copy()->addMinutes($durationMinutes)->lte($dayEnd)) {
                $candidateEnd = $candidate->copy()->addMinutes($durationMinutes);

                // Skip configured clinic lunch break
                if ($lunchEnabled && $lunchEnd->gt($lunchStart) && $candidate->lt($lunchEnd) && $candidateEnd->gt($lunchStart)) {
                    $candidate = $lunchEnd->copy();
                    continue;
                }

                $conflict = $existing->first(function ($appt) use ($candidate, $candidateEnd) {
                    return $appt->starts_at->lt($candidateEnd) && $appt->ends_at->gt($candidate);
                });

                if (! $conflict) {
                    return [
                        'starts_at' => self::clinicIso($candidate),
                        'ends_at' => self::clinicIso($candidateEnd),
                    ];
                }

                $candidate = $conflict->ends_at->copy()->seconds(0);
            }

            // Roll to next morning 08:00 (skip Sunday)
            $candidate = $candidate->copy()->addDay()->setTime(8, 0, 0);
            if ($candidate->isSunday()) {
                $candidate->addDay();
            }
        }

        $fallbackStart = $preferredStart->copy()->addDay()->setTime(8, 0, 0);

        return [
            'starts_at' => self::clinicIso($fallbackStart),
            'ends_at' => self::clinicIso($fallbackStart->copy()->addMinutes($durationMinutes)),
        ];
    }
}
