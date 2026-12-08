<?php

namespace Database\Seeders;

use App\Enums\Role;
use App\Models\Appointment;
use App\Models\Patient;
use App\Models\User;
use Illuminate\Database\Seeder;

class AppointmentSeeder extends Seeder
{
    public function run(): void
    {
        if (Appointment::count() > 0) {
            return;
        }

        $dentist = User::where('role', Role::Dentist)->where('is_active', true)->first();
        $receptionist = User::where('role', Role::Receptionist)->first() ?? User::first();
        $patients = Patient::orderBy('id')->take(3)->get();

        if (! $dentist || $patients->isEmpty()) {
            return;
        }

        $today = now()->startOfDay();
        $slots = [
            [0, 9, 0, 45, 'checked_in', 'Root canal follow-up (Tooth 14)'],
            [1, 10, 0, 30, 'confirmed', 'Scaling and polishing'],
            [2, 14, 0, 30, 'scheduled', 'Routine check-up'],
        ];

        foreach ($slots as [$idx, $hour, $min, $dur, $status, $reason]) {
            if (! isset($patients[$idx])) {
                continue;
            }
            $start = $today->copy()->setTime($hour, $min);
            Appointment::create([
                'patient_id' => $patients[$idx]->id,
                'dentist_id' => $dentist->id,
                'starts_at' => $start,
                'ends_at' => $start->copy()->addMinutes($dur),
                'status' => $status,
                'reason' => $reason,
                'created_by' => $receptionist->id,
            ]);
        }
    }
}
