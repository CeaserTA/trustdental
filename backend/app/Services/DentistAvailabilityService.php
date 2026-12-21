<?php

namespace App\Services;

use App\Enums\Role;
use App\Models\Appointment;
use App\Models\DentistProfile;
use App\Models\DentistShift;
use App\Models\DentistTimeOff;
use App\Models\RosterEntry;
use App\Models\Setting;
use App\Models\User;
use Carbon\Carbon;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;
use Illuminate\Support\Collection;

class DentistAvailabilityService
{
    public const ZONE = AppointmentService::CLINIC_ZONE;

    private const DAY_NAMES = [
        0 => 'Sunday',
        1 => 'Monday',
        2 => 'Tuesday',
        3 => 'Wednesday',
        4 => 'Thursday',
        5 => 'Friday',
        6 => 'Saturday',
    ];

    public function __construct(
        private readonly WebsiteContent $websiteContent,
        private readonly AppointmentService $appointments,
    ) {}

    public static function fromInput(string|CarbonInterface $value): CarbonImmutable
    {
        if ($value instanceof CarbonInterface) {
            return CarbonImmutable::instance($value)->setTimezone(self::ZONE);
        }

        return CarbonImmutable::parse($value, self::ZONE)->setTimezone(self::ZONE);
    }

    public static function fromDbWallTime(CarbonInterface $value): CarbonImmutable
    {
        return CarbonImmutable::parse($value->toDateTimeString(), self::ZONE);
    }

    public static function toDbWallTime(CarbonImmutable $value): Carbon
    {
        return Carbon::parse($value->setTimezone(self::ZONE)->toDateTimeString(), 'UTC');
    }

    public function clinicNow(): CarbonImmutable
    {
        return CarbonImmutable::now(self::ZONE);
    }

    public function pastGraceMinutes(): int
    {
        return max(0, min(60, (int) (Setting::getAllAsClinicArray()['booking_past_grace_minutes'] ?? 15)));
    }

    public function walkInCutoffMinutes(): int
    {
        return max(0, min(60, (int) (Setting::getAllAsClinicArray()['walk_in_cutoff_minutes'] ?? 0)));
    }

    public function walkInCutoffMessage(int $cutoff, string $boundaryLabel, CarbonImmutable $boundaryAt, int $minutesRemaining): string
    {
        $label = match ($boundaryLabel) {
            'lunch' => 'lunch break',
            'shift' => "the dentist's shift ends",
            default => 'clinic closing time',
        };
        $remainingText = $minutesRemaining === 1 ? '1 minute remains' : "{$minutesRemaining} minutes remain";

        return sprintf(
            'Walk-ins stop %d minutes before %s (%s). Only %s.',
            $cutoff,
            $label,
            $boundaryAt->format('H:i'),
            $remainingText
        );
    }

    public function isCodeOverridable(?string $code): bool
    {
        return in_array($code, ['in_the_past', 'outside_shift', 'on_time_off', 'during_lunch_break'], true);
    }

    public function canUserOverride(User $user): bool
    {
        if ($user->role === Role::Admin) {
            return true;
        }

        if ($user->role === Role::Receptionist) {
            return (bool) (Setting::getAllAsClinicArray()['allow_receptionist_override'] ?? false);
        }

        return false;
    }

    /**
     * Clinic opening hours for a given YYYY-MM-DD date in Africa/Kampala, or null if closed.
     *
     * @return array{opens: string, closes: string, open_at: CarbonImmutable, close_at: CarbonImmutable}|null
     */
    public function clinicHoursForDate(string $date): ?array
    {
        $hours = $this->websiteContent->settings()['hours'];
        $day = CarbonImmutable::parse($date, self::ZONE);

        if (in_array($date, $hours['closed_dates'] ?? [], true)) {
            return null;
        }

        $schedule = collect($hours['weekly'] ?? [])->firstWhere('day', $day->dayOfWeek);
        if (! $schedule || ! empty($schedule['closed'])) {
            return null;
        }

        $opens = substr((string) $schedule['opens'], 0, 5);
        $closes = substr((string) $schedule['closes'], 0, 5);

        return [
            'opens' => $opens,
            'closes' => $closes,
            'open_at' => CarbonImmutable::parse("{$date} {$opens}:00", self::ZONE),
            'close_at' => CarbonImmutable::parse("{$date} {$closes}:00", self::ZONE),
        ];
    }

    /**
     * Clinic lunch break window for a given YYYY-MM-DD date in Africa/Kampala, or null if disabled
     * or not applicable to that day's clinic working hours.
     *
     * @return array{start: string, end: string, start_at: CarbonImmutable, end_at: CarbonImmutable}|null
     */
    public function lunchBreakForDate(string $date): ?array
    {
        $settings = Setting::getAllAsClinicArray();
        if (empty($settings['lunch_break_enabled'])) {
            return null;
        }

        $clinicHours = $this->clinicHoursForDate($date);
        if (! $clinicHours) {
            return null;
        }

        $start = substr((string) ($settings['lunch_break_start'] ?? '13:00'), 0, 5);
        $end = substr((string) ($settings['lunch_break_end'] ?? '14:00'), 0, 5);
        $startAt = CarbonImmutable::parse("{$date} {$start}:00", self::ZONE);
        $endAt = CarbonImmutable::parse("{$date} {$end}:00", self::ZONE);

        if (! $endAt->gt($startAt)) {
            return null;
        }

        // If the day's working hours do not include the lunch window (e.g. Saturday ending at 13:00), no effect.
        if (! ($clinicHours['open_at']->lt($endAt) && $clinicHours['close_at']->gt($startAt))) {
            return null;
        }

        return [
            'start' => $start,
            'end' => $end,
            'start_at' => $startAt,
            'end_at' => $endAt,
        ];
    }

    /**
     * Returns a dentist's scheduled shifts for a given date (before subtracting time off).
     *
     * @return array<int, array{start: string, end: string, start_at: CarbonImmutable, end_at: CarbonImmutable, source: string, label: string}>
     */
    public function shiftsForDentistOnDate(User $dentist, string $date): array
    {
        $clinicHours = $this->clinicHoursForDate($date);
        $day = CarbonImmutable::parse($date, self::ZONE);

        if (($dentist->schedule_mode ?? 'weekly') === 'roster') {
            $entry = RosterEntry::query()
                ->with('shiftTemplate')
                ->where('user_id', $dentist->id)
                ->whereDate('date', $date)
                ->first();

            if (! $entry) {
                return [];
            }

            if ($entry->is_full_day) {
                if (! $clinicHours) {
                    return [];
                }

                return [[
                    'start' => $clinicHours['opens'],
                    'end' => $clinicHours['closes'],
                    'start_at' => $clinicHours['open_at'],
                    'end_at' => $clinicHours['close_at'],
                    'source' => 'roster',
                    'label' => 'Full day',
                ]];
            }

            if ($entry->shift_template_id && $entry->shiftTemplate) {
                $start = substr((string) $entry->shiftTemplate->start_time, 0, 5);
                $end = substr((string) $entry->shiftTemplate->end_time, 0, 5);

                return [[
                    'start' => $start,
                    'end' => $end,
                    'start_at' => CarbonImmutable::parse("{$date} {$start}:00", self::ZONE),
                    'end_at' => CarbonImmutable::parse("{$date} {$end}:00", self::ZONE),
                    'source' => 'roster',
                    'label' => $entry->shiftTemplate->name,
                ]];
            }

            if ($entry->custom_start_time && $entry->custom_end_time) {
                $start = substr((string) $entry->custom_start_time, 0, 5);
                $end = substr((string) $entry->custom_end_time, 0, 5);

                return [[
                    'start' => $start,
                    'end' => $end,
                    'start_at' => CarbonImmutable::parse("{$date} {$start}:00", self::ZONE),
                    'end_at' => CarbonImmutable::parse("{$date} {$end}:00", self::ZONE),
                    'source' => 'roster',
                    'label' => 'Custom',
                ]];
            }

            return [];
        }

        $rows = DentistShift::query()
            ->where('user_id', $dentist->id)
            ->where('weekday', $day->dayOfWeek)
            ->orderBy('start_time')
            ->get();

        return $rows->map(function (DentistShift $row) use ($date) {
            $start = substr((string) $row->start_time, 0, 5);
            $end = substr((string) $row->end_time, 0, 5);

            return [
                'start' => $start,
                'end' => $end,
                'start_at' => CarbonImmutable::parse("{$date} {$start}:00", self::ZONE),
                'end_at' => CarbonImmutable::parse("{$date} {$end}:00", self::ZONE),
                'source' => 'weekly',
                'label' => "{$start}–{$end}",
            ];
        })->all();
    }

    /**
     * Time off records overlapping a date (or interval) for a dentist.
     *
     * @return Collection<int, DentistTimeOff>
     */
    public function timeOffForInterval(int $dentistId, CarbonImmutable $startsAt, CarbonImmutable $endsAt): Collection
    {
        $startWall = $startsAt->setTimezone(self::ZONE)->toDateTimeString();
        $endWall = $endsAt->setTimezone(self::ZONE)->toDateTimeString();

        return DentistTimeOff::query()
            ->where('user_id', $dentistId)
            ->where('starts_at', '<', $endWall)
            ->where('ends_at', '>', $startWall)
            ->orderBy('starts_at')
            ->get();
    }

    /**
     * Single source of truth: is dentist D available from startsAt to endsAt?
     *
     * @return array{
     *   available: bool,
     *   code: 'in_the_past'|'outside_opening_hours'|'outside_shift'|'on_time_off'|'during_lunch_break'|'overlap'|null,
     *   message: string|null,
     *   shifts: array<int, array{start: string, end: string}>,
     *   conflict: Appointment|null,
     *   time_off: DentistTimeOff|null
     * }
     */
    public function checkAvailability(
        User $dentist,
        CarbonImmutable $startsAt,
        CarbonImmutable $endsAt,
        ?int $excludeAppointmentId = null,
        bool $checkOverlap = true,
        bool $lock = false,
        bool $checkPast = true
    ): array {
        $start = $startsAt->setTimezone(self::ZONE);
        $end = $endsAt->setTimezone(self::ZONE);

        if (! $end->gt($start)) {
            return [
                'available' => false,
                'code' => 'outside_shift',
                'message' => 'End time must be after start time.',
                'shifts' => [],
                'conflict' => null,
                'time_off' => null,
            ];
        }

        $date = $start->toDateString();
        $dayName = self::DAY_NAMES[$start->dayOfWeek];
        $shifts = $this->shiftsForDentistOnDate($dentist, $date);
        $shiftSummary = array_map(fn ($s) => ['start' => $s['start'], 'end' => $s['end']], $shifts);

        // 1. Clinic opening hours (includes full appointment duration; never overridable)
        $clinicHours = $this->clinicHoursForDate($date);
        if (! $clinicHours) {
            return [
                'available' => false,
                'code' => 'outside_opening_hours',
                'message' => sprintf('The clinic is closed on %s (%s).', $dayName, $start->format('j M Y')),
                'shifts' => $shiftSummary,
                'conflict' => null,
                'time_off' => null,
            ];
        }

        if ($start->toDateString() !== $end->toDateString()
            || $start->lt($clinicHours['open_at'])
            || $end->gt($clinicHours['close_at'])) {
            $detail = ($start->toDateString() !== $end->toDateString() || $end->gt($clinicHours['close_at']))
                ? sprintf('This appointment would end at %s.', $end->format('H:i'))
                : sprintf('This appointment would start at %s.', $start->format('H:i'));

            return [
                'available' => false,
                'code' => 'outside_opening_hours',
                'message' => sprintf(
                    'The clinic is open %s to %s on %s. %s',
                    $clinicHours['opens'],
                    $clinicHours['closes'],
                    $dayName,
                    $detail
                ),
                'shifts' => $shiftSummary,
                'conflict' => null,
                'time_off' => null,
            ];
        }

        // 2. Past time check in Africa/Kampala with configurable grace period (Admin overridable)
        if ($checkPast) {
            $cutoff = $this->clinicNow()->subMinutes($this->pastGraceMinutes());
            if ($start->lt($cutoff)) {
                return [
                    'available' => false,
                    'code' => 'in_the_past',
                    'message' => 'This time has already passed. Please choose a later time.',
                    'shifts' => $shiftSummary,
                    'conflict' => null,
                    'time_off' => null,
                ];
            }
        }

        // 3. Time off overrides weekly and roster shifts (including partial-day time off).
        $timeOff = $this->timeOffForInterval($dentist->id, $start, $end)->first();
        if ($timeOff) {
            $offStart = self::fromDbWallTime($timeOff->starts_at);
            $offEnd = self::fromDbWallTime($timeOff->ends_at);
            $typeLabel = match ($timeOff->type) {
                'sick' => 'sick leave',
                'leave' => 'leave',
                default => 'time off',
            };
            $rangeText = $offStart->toDateString() === $offEnd->toDateString()
                ? sprintf('on %s from %s to %s', $offStart->format('D, j M Y'), $offStart->format('H:i'), $offEnd->format('H:i'))
                : sprintf('from %s to %s', $offStart->format('j M Y H:i'), $offEnd->format('j M Y H:i'));

            return [
                'available' => false,
                'code' => 'on_time_off',
                'message' => sprintf('%s is on %s %s.', $dentist->name, $typeLabel, $rangeText),
                'shifts' => $shiftSummary,
                'conflict' => null,
                'time_off' => $timeOff,
            ];
        }

        // 4. Clinic lunch break (applies to every channel; ending at lunch start or starting at lunch end is allowed)
        $lunch = $this->lunchBreakForDate($date);
        if ($lunch && $start->lt($lunch['end_at']) && $end->gt($lunch['start_at'])) {
            return [
                'available' => false,
                'code' => 'during_lunch_break',
                'message' => sprintf(
                    'The clinic is closed for lunch from %s to %s. Please choose another time.',
                    $lunch['start'],
                    $lunch['end']
                ),
                'shifts' => $shiftSummary,
                'conflict' => null,
                'time_off' => null,
            ];
        }

        // 3. Dentist shift coverage: the entire interval must fit inside ONE shift.
        if (empty($shifts)) {
            return [
                'available' => false,
                'code' => 'outside_shift',
                'message' => sprintf('%s is not scheduled to work on %s.', $dentist->name, $dayName),
                'shifts' => [],
                'conflict' => null,
                'time_off' => null,
            ];
        }

        $fitsShift = false;
        foreach ($shifts as $shift) {
            if ($shift['start_at']->lte($start) && $shift['end_at']->gte($end)) {
                $fitsShift = true;
                break;
            }
        }

        if (! $fitsShift) {
            $ranges = array_map(fn ($s) => "{$s['start']} to {$s['end']}", $shifts);
            $shiftPhrase = count($ranges) === 1
                ? "Their shift on {$dayName} is {$ranges[0]}."
                : "Their shifts on {$dayName} are " . implode(' and ', $ranges) . '.';

            return [
                'available' => false,
                'code' => 'outside_shift',
                'message' => sprintf('%s does not work at this time. %s', $dentist->name, $shiftPhrase),
                'shifts' => $shiftSummary,
                'conflict' => null,
                'time_off' => null,
            ];
        }

        // 4. Appointment overlap check
        if ($checkOverlap) {
            $conflict = $this->appointments->findOverlap(
                $dentist->id,
                self::toDbWallTime($start),
                self::toDbWallTime($end),
                $excludeAppointmentId,
                $lock
            );
            if ($conflict) {
                return [
                    'available' => false,
                    'code' => 'overlap',
                    'message' => sprintf(
                        '%s already has an appointment from %s to %s.',
                        $dentist->name,
                        $conflict->starts_at->format('H:i'),
                        $conflict->ends_at->format('H:i')
                    ),
                    'shifts' => $shiftSummary,
                    'conflict' => $conflict,
                    'time_off' => null,
                ];
            }
        }

        return [
            'available' => true,
            'code' => null,
            'message' => null,
            'shifts' => $shiftSummary,
            'conflict' => null,
            'time_off' => null,
        ];
    }

    /**
     * Point-in-time check: is dentist D on duty at a single instant (half-open intervals [start, end))?
     * Must be inside clinic opening hours and a dentist shift, and outside lunch and time off.
     * Also returns the earliest upcoming boundary (closing, lunch start, or current shift end)
     * and the capped walk-in end time.
     *
     * @return array{
     *   on_duty: bool,
     *   code: 'outside_opening_hours'|'on_time_off'|'during_lunch_break'|'outside_shift'|null,
     *   message: string|null,
     *   shifts: array<int, array{start: string, end: string}>,
     *   current_shift: array{start: string, end: string, start_at: CarbonImmutable, end_at: CarbonImmutable}|null,
     *   boundary_at: CarbonImmutable|null,
     *   boundary_label: 'shift'|'lunch'|'closing'|null,
     *   minutes_remaining: int|null,
     *   capped_end_at: CarbonImmutable|null,
     *   walk_in_allowed: bool,
     *   walk_in_blocked_reason: string|null,
     *   time_off: DentistTimeOff|null
     * }
     */
    public function checkOnDutyAt(User $dentist, CarbonImmutable $instant): array
    {
        $t = $instant->setTimezone(self::ZONE);
        $date = $t->toDateString();
        $dayName = self::DAY_NAMES[$t->dayOfWeek];
        $shifts = $this->shiftsForDentistOnDate($dentist, $date);
        $shiftSummary = array_map(fn ($s) => ['start' => $s['start'], 'end' => $s['end']], $shifts);

        $emptyResult = [
            'on_duty' => false,
            'shifts' => $shiftSummary,
            'current_shift' => null,
            'boundary_at' => null,
            'boundary_label' => null,
            'minutes_remaining' => null,
            'capped_end_at' => null,
            'walk_in_allowed' => false,
            'walk_in_blocked_reason' => null,
            'time_off' => null,
        ];

        // 1. Clinic opening hours (half-open [open_at, close_at); never overridable)
        $clinicHours = $this->clinicHoursForDate($date);
        if (! $clinicHours) {
            return [
                ...$emptyResult,
                'code' => 'outside_opening_hours',
                'message' => sprintf('The clinic is closed on %s (%s).', $dayName, $t->format('j M Y')),
            ];
        }

        if ($t->lt($clinicHours['open_at']) || $t->gte($clinicHours['close_at'])) {
            return [
                ...$emptyResult,
                'code' => 'outside_opening_hours',
                'message' => sprintf(
                    'The clinic is open %s to %s on %s. It is currently %s.',
                    $clinicHours['opens'],
                    $clinicHours['closes'],
                    $dayName,
                    $t->format('H:i')
                ),
            ];
        }

        // 2. Time off overrides shifts and takes priority over lunch break in duty status
        $timeOff = $this->timeOffForInterval($dentist->id, $t, $t->addSecond())
            ->first(function (DentistTimeOff $off) use ($t) {
                $s = self::fromDbWallTime($off->starts_at);
                $e = self::fromDbWallTime($off->ends_at);
                return $s->lte($t) && $e->gt($t);
            });
        if ($timeOff) {
            $offStart = self::fromDbWallTime($timeOff->starts_at);
            $offEnd = self::fromDbWallTime($timeOff->ends_at);
            $typeLabel = match ($timeOff->type) {
                'sick' => 'sick leave',
                'leave' => 'leave',
                default => 'time off',
            };
            $rangeText = $offStart->toDateString() === $offEnd->toDateString()
                ? sprintf('on %s from %s to %s', $offStart->format('D, j M Y'), $offStart->format('H:i'), $offEnd->format('H:i'))
                : sprintf('from %s to %s', $offStart->format('j M Y H:i'), $offEnd->format('j M Y H:i'));

            return [
                ...$emptyResult,
                'code' => 'on_time_off',
                'message' => sprintf('%s is on %s %s.', $dentist->name, $typeLabel, $rangeText),
                'time_off' => $timeOff,
            ];
        }

        // 3. Clinic lunch break (half-open [start_at, end_at))
        $lunch = $this->lunchBreakForDate($date);
        if ($lunch && $t->gte($lunch['start_at']) && $t->lt($lunch['end_at'])) {
            return [
                ...$emptyResult,
                'code' => 'during_lunch_break',
                'message' => sprintf(
                    'The clinic is closed for lunch from %s to %s. Please try again after %s.',
                    $lunch['start'],
                    $lunch['end'],
                    $lunch['end']
                ),
            ];
        }

        // 4. Dentist shift coverage (half-open [shift.start_at, shift.end_at))
        if (empty($shifts)) {
            return [
                ...$emptyResult,
                'code' => 'outside_shift',
                'message' => sprintf('%s is not scheduled to work on %s.', $dentist->name, $dayName),
                'shifts' => [],
            ];
        }

        $currentShift = null;
        foreach ($shifts as $shift) {
            if ($shift['start_at']->lte($t) && $shift['end_at']->gt($t)) {
                $currentShift = $shift;
                break;
            }
        }

        if ($currentShift === null) {
            $ranges = array_map(fn ($s) => "{$s['start']} to {$s['end']}", $shifts);
            $shiftPhrase = count($ranges) === 1
                ? "Their shift on {$dayName} is {$ranges[0]}."
                : "Their shifts on {$dayName} are " . implode(' and ', $ranges) . '.';

            return [
                ...$emptyResult,
                'code' => 'outside_shift',
                'message' => sprintf('%s is not on shift right now. %s', $dentist->name, $shiftPhrase),
            ];
        }

        // 5. Earliest upcoming boundary: closing, lunch (if later today), or current shift end
        $candidates = [
            ['label' => 'closing', 'at' => $clinicHours['close_at']],
        ];
        if ($lunch && $lunch['start_at']->gt($t)) {
            $candidates[] = ['label' => 'lunch', 'at' => $lunch['start_at']];
        }
        $candidates[] = ['label' => 'shift', 'at' => $currentShift['end_at']];

        $boundary = $candidates[0];
        foreach (array_slice($candidates, 1) as $candidate) {
            if ($candidate['at']->lt($boundary['at'])) {
                $boundary = $candidate;
            }
        }

        $settings = Setting::getAllAsClinicArray();
        $defaultMinutes = max(15, (int) ($settings['default_appointment_minutes'] ?? 30));
        $cutoffMinutes = max(0, min(60, (int) ($settings['walk_in_cutoff_minutes'] ?? 0)));
        $minutesRemaining = max(0, (int) $t->diffInMinutes($boundary['at']));
        $defaultEnd = $t->addMinutes($defaultMinutes);
        $cappedEnd = $defaultEnd->lt($boundary['at']) ? $defaultEnd : $boundary['at'];
        $walkInAllowed = $minutesRemaining >= $cutoffMinutes;
        $walkInBlockedReason = $walkInAllowed
            ? null
            : $this->walkInCutoffMessage($cutoffMinutes, $boundary['label'], $boundary['at'], $minutesRemaining);

        return [
            'on_duty' => true,
            'code' => null,
            'message' => null,
            'shifts' => $shiftSummary,
            'current_shift' => $currentShift,
            'boundary_at' => $boundary['at'],
            'boundary_label' => $boundary['label'],
            'minutes_remaining' => $minutesRemaining,
            'capped_end_at' => $cappedEnd,
            'walk_in_allowed' => $walkInAllowed,
            'walk_in_blocked_reason' => $walkInBlockedReason,
            'time_off' => null,
        ];
    }

    /**
     * List active dentists who are on duty (within a shift, not on time off, clinic open)
     * during [startsAt, endsAt]. Optionally checks appointment overlap.
     *
     * @return Collection<int, array{id: int, name: string, schedule_mode: string, shifts: array, available: bool, busy: bool}>
     */
    public function dentistsOnDutyAt(
        CarbonImmutable $startsAt,
        CarbonImmutable $endsAt,
        ?int $excludeAppointmentId = null,
        bool $includeBusy = false
    ): Collection {
        $dentists = User::query()
            ->where('role', Role::Dentist->value)
            ->where('is_active', true)
            ->orderBy('name')
            ->get();

        return $dentists->map(function (User $dentist) use ($startsAt, $endsAt, $excludeAppointmentId) {
            $shiftCheck = $this->checkAvailability($dentist, $startsAt, $endsAt, $excludeAppointmentId, checkOverlap: false, checkPast: false);
            if (! $shiftCheck['available']) {
                return null;
            }

            $fullCheck = $this->checkAvailability($dentist, $startsAt, $endsAt, $excludeAppointmentId, checkOverlap: true, checkPast: false);

            return [
                'id' => $dentist->id,
                'name' => $dentist->name,
                'schedule_mode' => $dentist->schedule_mode ?? 'weekly',
                'shifts' => $shiftCheck['shifts'],
                'available' => $fullCheck['available'],
                'busy' => ! $fullCheck['available'] && $fullCheck['code'] === 'overlap',
            ];
        })->filter(fn ($item) => $item !== null && ($includeBusy || $item['available']))->values();
    }

    /**
     * Free 30-minute-step slots for a single dentist on a date (ISO-8601 strings in Africa/Kampala).
     *
     * @return array<int, string>
     */
    public function freeSlotsForDentist(
        User $dentist,
        string $date,
        int $durationMinutes,
        ?CarbonImmutable $minimumStart = null
    ): array {
        $clinicHours = $this->clinicHoursForDate($date);
        if (! $clinicHours) {
            return [];
        }

        $shifts = $this->shiftsForDentistOnDate($dentist, $date);
        if (empty($shifts)) {
            return [];
        }

        $dayStart = CarbonImmutable::parse("{$date} 00:00:00", self::ZONE);
        $dayEnd = $dayStart->endOfDay();
        $lunch = $this->lunchBreakForDate($date);

        $timeOffs = $this->timeOffForInterval($dentist->id, $dayStart, $dayEnd)
            ->map(fn (DentistTimeOff $off) => [
                'start' => self::fromDbWallTime($off->starts_at),
                'end' => self::fromDbWallTime($off->ends_at),
            ]);

        $appointments = Appointment::query()
            ->where('dentist_id', $dentist->id)
            ->whereNotIn('status', Appointment::INACTIVE_STATUSES)
            ->where('starts_at', '<', $clinicHours['close_at']->toDateTimeString())
            ->where('ends_at', '>', $clinicHours['open_at']->toDateTimeString())
            ->get(['starts_at', 'ends_at'])
            ->map(fn (Appointment $appt) => [
                'start' => self::fromDbWallTime($appt->starts_at),
                'end' => self::fromDbWallTime($appt->ends_at),
            ]);

        $now = $this->clinicNow();
        $effectiveMin = ($minimumStart && $minimumStart->gt($now)) ? $minimumStart : $now;

        $slots = [];
        foreach ($shifts as $shift) {
            $windowStart = $shift['start_at']->gt($clinicHours['open_at']) ? $shift['start_at'] : $clinicHours['open_at'];
            $windowEnd = $shift['end_at']->lt($clinicHours['close_at']) ? $shift['end_at'] : $clinicHours['close_at'];

            for ($start = $windowStart; $start->addMinutes($durationMinutes)->lte($windowEnd); $start = $start->addMinutes(30)) {
                $end = $start->addMinutes($durationMinutes);

                if ($start->lt($effectiveMin)) {
                    continue;
                }

                if ($lunch && $start->lt($lunch['end_at']) && $end->gt($lunch['start_at'])) {
                    continue;
                }

                $hitsTimeOff = $timeOffs->contains(
                    fn ($off) => $off['start']->lt($end) && $off['end']->gt($start)
                );
                if ($hitsTimeOff) {
                    continue;
                }

                $hitsAppt = $appointments->contains(
                    fn ($appt) => $appt['start']->lt($end) && $appt['end']->gt($start)
                );
                if ($hitsAppt) {
                    continue;
                }

                $slots[$start->toIso8601String()] = true;
            }
        }

        $result = array_keys($slots);
        sort($result);

        return $result;
    }

    /**
     * Union of free slots across all active dentists on duty ("Any dentist").
     *
     * @return array<int, string>
     */
    public function freeSlotsForAnyDentist(
        string $date,
        int $durationMinutes,
        ?CarbonImmutable $minimumStart = null,
        bool $publicOnly = false
    ): array {
        $dentists = User::query()
            ->where('role', Role::Dentist->value)
            ->where('is_active', true)
            ->orderBy('name')
            ->get();

        if ($publicOnly) {
            $hiddenIds = DentistProfile::query()
                ->where('show_on_website', false)
                ->pluck('user_id')
                ->all();
            $dentists = $dentists->reject(fn (User $d) => in_array($d->id, $hiddenIds, true));
        }

        $union = [];
        foreach ($dentists as $dentist) {
            foreach ($this->freeSlotsForDentist($dentist, $date, $durationMinutes, $minimumStart) as $slot) {
                $union[$slot] = true;
            }
        }

        $result = array_keys($union);
        sort($result);

        return $result;
    }

    /**
     * Future active appointments for a dentist that now fall outside their shifts or inside time off.
     * Never auto-cancels them; returned so staff can reschedule.
     *
     * @return array<int, array{id: int, patient_name: string, starts_at: string, ends_at: string, status: string, reason: string, conflict_code: string|null, conflict_message: string|null}>
     */
    public function affectedFutureAppointments(int $dentistId, ?string $fromDate = null, ?string $toDate = null): array
    {
        $dentist = User::find($dentistId);
        if (! $dentist) {
            return [];
        }

        $nowWall = CarbonImmutable::now(self::ZONE)->toDateTimeString();
        $query = Appointment::query()
            ->with('patient')
            ->where('dentist_id', $dentistId)
            ->whereNotIn('status', Appointment::INACTIVE_STATUSES)
            ->where('ends_at', '>', $nowWall)
            ->orderBy('starts_at');

        if ($fromDate) {
            $query->where('ends_at', '>=', "{$fromDate} 00:00:00");
        }
        if ($toDate) {
            $query->where('starts_at', '<=', "{$toDate} 23:59:59");
        }

        $affected = [];
        foreach ($query->get() as $appt) {
            $start = self::fromDbWallTime($appt->starts_at);
            $end = self::fromDbWallTime($appt->ends_at);
            $check = $this->checkAvailability($dentist, $start, $end, $appt->id, checkOverlap: false, checkPast: false);
            if (! $check['available']) {
                $affected[] = [
                    'id' => $appt->id,
                    'patient_name' => $appt->patient?->full_name ?? 'Patient',
                    'starts_at' => AppointmentService::clinicIso($appt->starts_at),
                    'ends_at' => AppointmentService::clinicIso($appt->ends_at),
                    'status' => $appt->status,
                    'reason' => $appt->reason,
                    'conflict_code' => $check['code'],
                    'conflict_message' => $check['message'],
                ];
            }
        }

        return $affected;
    }

    /**
     * Future active appointments across all dentists that overlap the current clinic lunch break.
     * Never auto-cancels or moves them.
     *
     * @return array<int, array{id: int, patient_name: string, dentist_name: string, starts_at: string, ends_at: string, status: string, reason: string, conflict_code: string, conflict_message: string}>
     */
    public function affectedFutureAppointmentsForLunch(): array
    {
        $nowWall = CarbonImmutable::now(self::ZONE)->toDateTimeString();
        $appointments = Appointment::query()
            ->with(['patient', 'dentist'])
            ->whereNotIn('status', Appointment::INACTIVE_STATUSES)
            ->where('ends_at', '>', $nowWall)
            ->orderBy('starts_at')
            ->get();

        $affected = [];
        foreach ($appointments as $appt) {
            $start = self::fromDbWallTime($appt->starts_at);
            $end = self::fromDbWallTime($appt->ends_at);
            $lunch = $this->lunchBreakForDate($start->toDateString());
            if ($lunch && $start->lt($lunch['end_at']) && $end->gt($lunch['start_at'])) {
                $affected[] = [
                    'id' => $appt->id,
                    'patient_name' => $appt->patient?->full_name ?? 'Patient',
                    'dentist_name' => $appt->dentist?->name ?? '',
                    'starts_at' => AppointmentService::clinicIso($appt->starts_at),
                    'ends_at' => AppointmentService::clinicIso($appt->ends_at),
                    'status' => $appt->status,
                    'reason' => $appt->reason,
                    'conflict_code' => 'during_lunch_break',
                    'conflict_message' => sprintf(
                        'Overlaps clinic lunch break (%s–%s).',
                        $lunch['start'],
                        $lunch['end']
                    ),
                ];
            }
        }

        return $affected;
    }

    /**
     * Summary of each active dentist's duty status for today (Admin & Receptionist dashboards).
     *
     * @return array<int, array{dentist_id: int, dentist_name: string, schedule_mode: string, shifts: array<int, array{start: string, end: string}>, shifts_label: string, status: 'on_duty_now'|'lunch_break'|'later_today'|'off'|'on_leave', time_off_note: string|null}>
     */
    public function dentistsOnDutyToday(?CarbonImmutable $now = null): array
    {
        $now = ($now ?? CarbonImmutable::now(self::ZONE))->setTimezone(self::ZONE)->seconds(0);
        $today = $now->toDateString();
        $dayStart = $now->startOfDay();
        $dayEnd = $now->endOfDay();

        $clinicHours = $this->clinicHoursForDate($today);
        $dentists = User::query()
            ->where('role', Role::Dentist->value)
            ->where('is_active', true)
            ->orderBy('name')
            ->get();

        return $dentists->map(function (User $dentist) use ($now, $today, $dayStart, $dayEnd, $clinicHours) {
            $shifts = $clinicHours ? $this->shiftsForDentistOnDate($dentist, $today) : [];
            $shiftPairs = array_map(fn ($s) => ['start' => $s['start'], 'end' => $s['end']], $shifts);
            $shiftsLabel = empty($shiftPairs)
                ? 'Off'
                : implode(', ', array_map(fn ($s) => "{$s['start']}–{$s['end']}", $shiftPairs));

            $duty = $this->checkOnDutyAt($dentist, $now);
            if ($duty['on_duty']) {
                return [
                    'dentist_id' => $dentist->id,
                    'dentist_name' => $dentist->name,
                    'schedule_mode' => $dentist->schedule_mode ?? 'weekly',
                    'shifts' => $shiftPairs,
                    'shifts_label' => $shiftsLabel,
                    'status' => 'on_duty_now',
                    'time_off_note' => null,
                ];
            }

            $timeOffs = $this->timeOffForInterval($dentist->id, $dayStart, $dayEnd);
            $activeTimeOffNow = $duty['time_off'] ?? $timeOffs->first(function (DentistTimeOff $off) use ($now) {
                $s = self::fromDbWallTime($off->starts_at);
                $e = self::fromDbWallTime($off->ends_at);
                return $s->lte($now) && $e->gt($now);
            });

            // Check if time off covers all of today's shifts
            $coversAllShifts = ! empty($shifts) && collect($shifts)->every(function ($shift) use ($timeOffs) {
                return $timeOffs->contains(function (DentistTimeOff $off) use ($shift) {
                    $s = self::fromDbWallTime($off->starts_at);
                    $e = self::fromDbWallTime($off->ends_at);
                    return $s->lte($shift['start_at']) && $e->gte($shift['end_at']);
                });
            });

            if ($activeTimeOffNow || $coversAllShifts || (empty($shifts) && $timeOffs->isNotEmpty())) {
                $off = $activeTimeOffNow ?? $timeOffs->first();
                return [
                    'dentist_id' => $dentist->id,
                    'dentist_name' => $dentist->name,
                    'schedule_mode' => $dentist->schedule_mode ?? 'weekly',
                    'shifts' => $shiftPairs,
                    'shifts_label' => $shiftsLabel,
                    'status' => 'on_leave',
                    'time_off_note' => $off?->note,
                ];
            }

            if (empty($shifts) || ! $clinicHours) {
                return [
                    'dentist_id' => $dentist->id,
                    'dentist_name' => $dentist->name,
                    'schedule_mode' => $dentist->schedule_mode ?? 'weekly',
                    'shifts' => $shiftPairs,
                    'shifts_label' => $shiftsLabel,
                    'status' => 'off',
                    'time_off_note' => null,
                ];
            }

            $inShiftNow = collect($shifts)->contains(
                fn ($shift) => $shift['start_at']->lte($now) && $shift['end_at']->gt($now)
            );
            if ($duty['code'] === 'during_lunch_break' && $inShiftNow) {
                return [
                    'dentist_id' => $dentist->id,
                    'dentist_name' => $dentist->name,
                    'schedule_mode' => $dentist->schedule_mode ?? 'weekly',
                    'shifts' => $shiftPairs,
                    'shifts_label' => $shiftsLabel,
                    'status' => 'lunch_break',
                    'time_off_note' => null,
                ];
            }

            $laterToday = $now->lt($clinicHours['close_at']) && collect($shifts)->contains(
                fn ($shift) => $shift['start_at']->gt($now) && $shift['start_at']->lt($clinicHours['close_at'])
            );

            return [
                'dentist_id' => $dentist->id,
                'dentist_name' => $dentist->name,
                'schedule_mode' => $dentist->schedule_mode ?? 'weekly',
                'shifts' => $shiftPairs,
                'shifts_label' => $shiftsLabel,
                'status' => $laterToday ? 'later_today' : 'off',
                'time_off_note' => null,
            ];
        })->all();
    }

    /**
     * Calendar shading payload for a date range [from, to] (optional single dentist_id).
     *
     * @return array<int, array{dentist_id: int, dentist_name: string, schedule_mode: string, days: array<string, array{shifts: array, time_off: array}>}>
     */
    public function calendarScheduleForRange(string $fromDate, string $toDate, ?int $dentistId = null): array
    {
        $dentists = User::query()
            ->where('role', Role::Dentist->value)
            ->where('is_active', true)
            ->when($dentistId !== null, fn ($q) => $q->whereKey($dentistId))
            ->orderBy('name')
            ->get();

        $start = CarbonImmutable::parse($fromDate, self::ZONE)->startOfDay();
        $end = CarbonImmutable::parse($toDate, self::ZONE)->startOfDay();
        $dates = [];
        for ($d = $start; $d->lte($end) && count($dates) < 31; $d = $d->addDay()) {
            $dates[] = $d->toDateString();
        }

        return $dentists->map(function (User $dentist) use ($dates) {
            $days = [];
            foreach ($dates as $date) {
                $dayStart = CarbonImmutable::parse("{$date} 00:00:00", self::ZONE);
                $dayEnd = $dayStart->endOfDay();
                $clinicHours = $this->clinicHoursForDate($date);
                $shifts = $clinicHours ? $this->shiftsForDentistOnDate($dentist, $date) : [];
                $timeOffs = $this->timeOffForInterval($dentist->id, $dayStart, $dayEnd);

                $days[$date] = [
                    'shifts' => array_map(fn ($s) => [
                        'start' => $s['start'],
                        'end' => $s['end'],
                        'label' => $s['label'],
                    ], $shifts),
                    'time_off' => $timeOffs->map(function (DentistTimeOff $off) use ($dayStart, $dayEnd) {
                        $s = self::fromDbWallTime($off->starts_at);
                        $e = self::fromDbWallTime($off->ends_at);
                        $clampedStart = $s->lt($dayStart) ? $dayStart : $s;
                        $clampedEnd = $e->gt($dayEnd) ? $dayEnd : $e;

                        return [
                            'id' => $off->id,
                            'start' => $clampedStart->format('H:i'),
                            'end' => $clampedEnd->format('H:i'),
                            'type' => $off->type,
                            'note' => $off->note,
                        ];
                    })->values()->all(),
                ];
            }

            return [
                'dentist_id' => $dentist->id,
                'dentist_name' => $dentist->name,
                'schedule_mode' => $dentist->schedule_mode ?? 'weekly',
                'days' => $days,
            ];
        })->values()->all();
    }
}
