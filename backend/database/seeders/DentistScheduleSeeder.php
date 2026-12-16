<?php

namespace Database\Seeders;

use App\Enums\Role;
use App\Models\DentistShift;
use App\Models\DentistTimeOff;
use App\Models\RosterEntry;
use App\Models\ShiftTemplate;
use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Database\Seeder;

class DentistScheduleSeeder extends Seeder
{
    public function run(): void
    {
        $morning = ShiftTemplate::firstOrCreate(
            ['name' => 'Morning'],
            ['start_time' => '08:00', 'end_time' => '13:00']
        );
        $afternoon = ShiftTemplate::firstOrCreate(
            ['name' => 'Afternoon'],
            ['start_time' => '14:00', 'end_time' => '17:00']
        );
        ShiftTemplate::firstOrCreate(
            ['name' => 'Full day'],
            ['start_time' => '08:00', 'end_time' => '17:00']
        );

        $dentists = User::where('role', Role::Dentist->value)
            ->where('is_active', true)
            ->orderBy('id')
            ->get();

        if ($dentists->isEmpty()) {
            return;
        }

        $admin = User::where('role', Role::Admin->value)->first();

        // Dentist 1: Weekly Mon–Fri 08:00–17:00
        if ($d1 = $dentists->get(0)) {
            $d1->update(['schedule_mode' => 'weekly']);
            DentistShift::where('user_id', $d1->id)->delete();
            foreach ([1, 2, 3, 4, 5] as $day) {
                DentistShift::create([
                    'user_id' => $d1->id,
                    'weekday' => $day,
                    'start_time' => '08:00',
                    'end_time' => '17:00',
                ]);
            }
        }

        // Dentist 2: Weekly Mon, Wed, Fri 08:00–13:00
        if ($d2 = $dentists->get(1)) {
            $d2->update(['schedule_mode' => 'weekly']);
            DentistShift::where('user_id', $d2->id)->delete();
            foreach ([1, 3, 5] as $day) {
                DentistShift::create([
                    'user_id' => $d2->id,
                    'weekday' => $day,
                    'start_time' => '08:00',
                    'end_time' => '13:00',
                ]);
            }
        }

        // Dentist 3: Roster mode with Morning & Afternoon shifts across this week + 1 upcoming time-off
        if ($d3 = $dentists->get(2)) {
            $d3->update(['schedule_mode' => 'roster']);
            DentistShift::where('user_id', $d3->id)->delete();
            RosterEntry::where('user_id', $d3->id)->delete();

            $monday = CarbonImmutable::now('Africa/Kampala')->startOfWeek(CarbonImmutable::MONDAY);
            $weekPlan = [
                0 => $morning->id,   // Mon Morning
                1 => $afternoon->id, // Tue Afternoon
                2 => $morning->id,   // Wed Morning
                3 => $afternoon->id, // Thu Afternoon
                4 => $morning->id,   // Fri Morning
            ];
            foreach ($weekPlan as $offset => $tplId) {
                RosterEntry::create([
                    'user_id' => $d3->id,
                    'date' => $monday->addDays($offset)->toDateString(),
                    'shift_template_id' => $tplId,
                    'is_full_day' => false,
                ]);
            }

            if (! DentistTimeOff::where('user_id', $d3->id)->exists()) {
                $leaveDay = $monday->addWeek()->addDays(2); // Next Wednesday
                DentistTimeOff::create([
                    'user_id' => $d3->id,
                    'starts_at' => $leaveDay->setTime(8, 0),
                    'ends_at' => $leaveDay->setTime(17, 0),
                    'type' => 'leave',
                    'note' => 'Annual leave day',
                    'created_by' => $admin?->id,
                ]);
            }
        }
    }
}
