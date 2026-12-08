<?php

namespace App\Services;

use App\Models\Appointment;
use Carbon\Carbon;

class AppointmentService
{
    /**
     * Find any active (non-cancelled, non-no_show) appointment for the dentist overlapping [startsAt, endsAt).
     */
    public function findOverlap(
        int $dentistId,
        Carbon $startsAt,
        Carbon $endsAt,
        ?int $excludeAppointmentId = null
    ): ?Appointment {
        return Appointment::query()
            ->where('dentist_id', $dentistId)
            ->whereNotIn('status', Appointment::INACTIVE_STATUSES)
            ->when($excludeAppointmentId, fn ($q) => $q->where('id', '!=', $excludeAppointmentId))
            ->where('starts_at', '<', $endsAt)
            ->where('ends_at', '>', $startsAt)
            ->orderBy('starts_at')
            ->first();
    }

    /**
     * Compute the next available slot for a dentist starting at or after $preferredStart,
     * respecting clinic working hours (08:00-17:00) and lunch break (12:30-13:30).
     *
     * @return array{starts_at: string, ends_at: string}
     */
    public function findNextFreeSlot(
        int $dentistId,
        Carbon $preferredStart,
        int $durationMinutes = 30,
        ?int $excludeAppointmentId = null
    ): array {
        $candidate = $preferredStart->copy()->seconds(0);

        for ($dayOffset = 0; $dayOffset < 14; $dayOffset++) {
            $dayStart = $candidate->copy()->setTime(8, 0, 0);
            $lunchStart = $candidate->copy()->setTime(12, 30, 0);
            $lunchEnd = $candidate->copy()->setTime(13, 30, 0);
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

                // Skip lunch break (12:30 - 13:30)
                if ($candidate->lt($lunchEnd) && $candidateEnd->gt($lunchStart)) {
                    $candidate = $lunchEnd->copy();
                    continue;
                }

                $conflict = $existing->first(function ($appt) use ($candidate, $candidateEnd) {
                    return $appt->starts_at->lt($candidateEnd) && $appt->ends_at->gt($candidate);
                });

                if (! $conflict) {
                    return [
                        'starts_at' => $candidate->toIso8601String(),
                        'ends_at' => $candidateEnd->toIso8601String(),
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
            'starts_at' => $fallbackStart->toIso8601String(),
            'ends_at' => $fallbackStart->copy()->addMinutes($durationMinutes)->toIso8601String(),
        ];
    }
}
