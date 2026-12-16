<?php

namespace Database\Seeders;

use Illuminate\Database\Seeder;

class DatabaseSeeder extends Seeder
{
    public function run(): void
    {
        $this->call([
            UserSeeder::class,
            DentistScheduleSeeder::class,
            SettingSeeder::class,
            PatientSeeder::class,
            AppointmentSeeder::class,
            ClinicalSeeder::class,
            BillingSeeder::class,
            SmsSeeder::class,
            WebsiteContentSeeder::class,
        ]);
    }
}
