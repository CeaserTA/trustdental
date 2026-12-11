<?php

namespace App\Services;

use App\Enums\Role;
use App\Models\Appointment;
use App\Models\DentistProfile;
use App\Models\Setting;
use App\Models\User;
use Carbon\CarbonImmutable;

class BookingAvailability
{
    public const ZONE = AppointmentService::CLINIC_ZONE;

    public function __construct(private readonly WebsiteContent $content) {}

    public function duration(): int
    {
        return max(15, min(240, Setting::getAllAsClinicArray()['default_appointment_minutes']));
    }

    public function dateAllowed(string $date): bool
    {
        $today = CarbonImmutable::today(self::ZONE);
        return $date >= $today->addDay()->toDateString() && $date <= $today->addDays(30)->toDateString();
    }

    public function publicDentist(int $id): bool
    {
        return User::whereKey($id)->where('role', Role::Dentist->value)->where('is_active', true)->exists()
            && (DentistProfile::where('user_id', $id)->first()?->show_on_website ?? true);
    }

    public function slots(string $date, ?int $dentistId): array
    {
        $hours = $this->content->settings()['hours'];
        $day = CarbonImmutable::parse($date, self::ZONE);
        $schedule = collect($hours['weekly'])->firstWhere('day', $day->dayOfWeek);
        if (! $schedule || $schedule['closed'] || in_array($date, $hours['closed_dates'], true)) {
            return [];
        }

        $open = CarbonImmutable::parse($date.' '.$schedule['opens'], self::ZONE);
        $close = CarbonImmutable::parse($date.' '.$schedule['closes'], self::ZONE);
        $lunchStart = $day->setTime(12, 30);
        $lunchEnd = $day->setTime(13, 30);
        $minimum = CarbonImmutable::now(self::ZONE)->addMinutes(max(0, config('website.minimum_notice_minutes')));
        $duration = $this->duration();
        $dentists = User::where('role', Role::Dentist->value)->where('is_active', true)
            ->when($dentistId !== null, fn ($query) => $query->whereKey($dentistId))->pluck('id');
        if ($dentists->isEmpty()) {
            return [];
        }

        // Existing calendar stores Kampala wall times in its datetime columns.
        $appointments = Appointment::whereIn('dentist_id', $dentists)
            ->whereNotIn('status', Appointment::INACTIVE_STATUSES)
            ->where('starts_at', '<', $close->toDateTimeString())
            ->where('ends_at', '>', $open->toDateTimeString())
            ->get(['dentist_id', 'starts_at', 'ends_at'])->groupBy('dentist_id');
        $slots = [];
        for ($start = $open; $start->addMinutes($duration)->lte($close); $start = $start->addMinutes(30)) {
            $end = $start->addMinutes($duration);
            if ($start->lt($minimum) || ($start->lt($lunchEnd) && $end->gt($lunchStart))) {
                continue;
            }
            $free = $dentists->contains(fn ($id) => ! ($appointments->get($id)?->contains(
                fn ($item) => $item->starts_at->toDateTimeString() < $end->toDateTimeString()
                    && $item->ends_at->toDateTimeString() > $start->toDateTimeString()
            ) ?? false));
            if ($free) {
                $slots[] = $start->toIso8601String();
            }
        }
        return $slots;
    }

}
