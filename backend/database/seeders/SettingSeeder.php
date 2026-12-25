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
            'branch_name' => 'Mbarara, Uganda',
            'address' => 'Mbarara, Uganda',
            'phone' => '+256 772 200 100',
            'currency' => 'UGX',
            'working_hours' => 'Mon–Sat · 08:00–17:00',
            'default_appointment_minutes' => '30',
            'discount_approval_limit' => '50000',
            'recall_months' => '6',
            'invoice_footer' => 'Thank you for trusting Trust Dental Clinic. Payment due within 14 days.',
            'allow_receptionist_override' => '0',
            'lunch_break_enabled' => '1',
            'lunch_break_start' => '13:00',
            'lunch_break_end' => '14:00',
            'patient_adult_age' => '18',
            'insurance_declaration_text' => Setting::DEFAULT_INSURANCE_DECLARATION_TEXT,
            'insurance_declaration_version' => '1',
        ];

        foreach ($defaults as $key => $value) {
            Setting::updateOrCreate(['key' => $key], ['value' => $value]);
        }
    }
}
