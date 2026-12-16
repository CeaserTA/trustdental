<?php

namespace App\Services;

use App\Enums\Role;
use App\Models\DentistProfile;
use App\Models\Setting;
use App\Models\User;
use Carbon\CarbonImmutable;

class BookingAvailability
{
    public const ZONE = AppointmentService::CLINIC_ZONE;

    public function __construct(
        private readonly DentistAvailabilityService $dentistAvailability,
    ) {}

    public function duration(): int
    {
        return max(15, min(240, Setting::getAllAsClinicArray()['default_appointment_minutes']));
    }

    public function dateAllowed(string $date): bool
    {
        $today = CarbonImmutable::today(self::ZONE);
        return $date >= $today->toDateString() && $date <= $today->addDays(90)->toDateString();
    }

    public function publicDentist(int $id): bool
    {
        return User::whereKey($id)->where('role', Role::Dentist->value)->where('is_active', true)->exists()
            && (DentistProfile::where('user_id', $id)->first()?->show_on_website ?? true);
    }

    public function slots(string $date, ?int $dentistId): array
    {
        $minimum = CarbonImmutable::now(self::ZONE)->addMinutes(max(0, config('website.minimum_notice_minutes')));
        $duration = $this->duration();

        if ($dentistId !== null) {
            $dentist = User::whereKey($dentistId)
                ->where('role', Role::Dentist->value)
                ->where('is_active', true)
                ->first();

            if (! $dentist) {
                return [];
            }

            return $this->dentistAvailability->freeSlotsForDentist(
                $dentist,
                $date,
                $duration,
                $minimum,
                skipClinicLunch: true,
            );
        }

        return $this->dentistAvailability->freeSlotsForAnyDentist(
            $date,
            $duration,
            $minimum,
            publicOnly: true,
            skipClinicLunch: true,
        );
    }
}
