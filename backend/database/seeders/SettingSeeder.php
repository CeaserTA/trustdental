<?php

namespace Database\Seeders;

use App\Models\Setting;
use Illuminate\Database\Seeder;

class SettingSeeder extends Seeder
{
    public function run(): void
    {
        $defaults = [
            'clinic_name' => 'Trust Dental',
            'branch_name' => 'Kololo, Kampala',
            'address' => 'Plot 12, Acacia Avenue, Kololo, Kampala',
            'phone' => '+256 772 200 100',
            'currency' => 'UGX',
            'working_hours' => 'Mon–Sat · 08:00–17:00',
            'default_appointment_minutes' => '30',
            'discount_approval_limit' => '50000',
            'invoice_footer' => 'Thank you for trusting Trust Dental Clinic. Payment due within 14 days.',
        ];

        foreach ($defaults as $key => $value) {
            Setting::updateOrCreate(['key' => $key], ['value' => $value]);
        }
    }
}
