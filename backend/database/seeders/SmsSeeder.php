<?php

namespace Database\Seeders;

use App\Models\SmsTemplate;
use Illuminate\Database\Seeder;

class SmsSeeder extends Seeder
{
    public function run(): void
    {
        $templates = [
            [
                'name' => 'Appointment Confirmation',
                'event_type' => 'confirmation',
                'body' => 'Hello {patient_name}, your dental appointment at {clinic_name} with {dentist_name} is confirmed for {date} at {time}.',
            ],
            [
                'name' => '24-Hour Appointment Reminder',
                'event_type' => 'reminder',
                'body' => 'Reminder from {clinic_name}: Hello {patient_name}, your appointment with {dentist_name} is tomorrow ({date}) at {time}. Reply if you need to reschedule.',
            ],
            [
                'name' => 'Balance Payment Reminder',
                'event_type' => 'payment_reminder',
                'body' => 'Hello {patient_name}, a friendly reminder of your outstanding balance of {balance} at {clinic_name}. Thank you.',
            ],
            [
                'name' => 'Post-Treatment Follow-Up',
                'event_type' => 'follow_up',
                'body' => 'Hello {patient_name}, thank you for visiting {clinic_name}. Please call us if you experience any discomfort after your procedure.',
            ],
        ];

        foreach ($templates as $tpl) {
            SmsTemplate::firstOrCreate(
                ['event_type' => $tpl['event_type'], 'name' => $tpl['name']],
                ['body' => $tpl['body'], 'is_active' => true]
            );
        }
    }
}
