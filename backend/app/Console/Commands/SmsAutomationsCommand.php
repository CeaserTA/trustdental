<?php

namespace App\Console\Commands;

use App\Models\Appointment;
use App\Models\Invoice;
use App\Models\Setting;
use App\Models\SmsTemplate;
use App\Services\SmsService;
use Illuminate\Console\Command;

class SmsAutomationsCommand extends Command
{
    protected $signature = 'clinic:send-sms-reminders';

    protected $description = 'Send automated appointment reminders and overdue payment reminders (with duplicate prevention).';

    public function handle(SmsService $sms): int
    {
        $clinicName = Setting::where('key', 'clinic_name')->value('value') ?? 'Trust Dental Clinic';
        $sent = 0;

        // 1. Appointment reminders
        $reminderEnabled = (Setting::where('key', 'sms_auto_appointment_reminder')->value('value') ?? '1') === '1';
        if ($reminderEnabled) {
            $hoursBefore = (int) (Setting::where('key', 'sms_auto_reminder_hours_before')->value('value') ?? 24);
            $template = SmsTemplate::where('event_type', 'reminder')->where('is_active', true)->first();

            if ($template) {
                $appointments = Appointment::with(['patient', 'dentist'])
                    ->whereIn('status', ['scheduled', 'confirmed'])
                    ->whereBetween('starts_at', [now(), now()->addHours($hoursBefore)])
                    ->get();

                foreach ($appointments as $appt) {
                    if (! $appt->patient || $appt->patient->sms_opt_out) {
                        continue;
                    }

                    $body = $sms->renderTemplate($template->body, [
                        'patient_name' => $appt->patient->first_name,
                        'date' => $appt->starts_at->format('d M Y'),
                        'time' => $appt->starts_at->format('H:i'),
                        'dentist_name' => $appt->dentist?->name ?? 'your dentist',
                        'clinic_name' => $clinicName,
                    ]);

                    $msg = $sms->send(
                        rawPhone: $appt->patient->phone,
                        body: $body,
                        eventType: 'reminder',
                        patient: $appt->patient,
                        dedupeKey: "appt_reminder_{$appt->id}",
                        respectQuietHours: true,
                        throwOnOptOut: false
                    );

                    if ($msg) {
                        $sent++;
                    }
                }
            }
        }

        // 2. Payment reminders (overdue invoices)
        $paymentEnabled = (Setting::where('key', 'sms_auto_payment_reminder')->value('value') ?? '0') === '1';
        if ($paymentEnabled) {
            $template = SmsTemplate::where('event_type', 'payment_reminder')->where('is_active', true)->first();
            if ($template) {
                $overdue = Invoice::with('patient')
                    ->where('status', '!=', 'void')
                    ->where('balance', '>', 0)
                    ->whereDate('due_date', '<', now()->toDateString())
                    ->get();

                foreach ($overdue as $inv) {
                    if (! $inv->patient || $inv->patient->sms_opt_out) {
                        continue;
                    }

                    $body = $sms->renderTemplate($template->body, [
                        'patient_name' => $inv->patient->first_name,
                        'balance' => 'UGX ' . number_format($inv->balance),
                        'clinic_name' => $clinicName,
                    ]);

                    $msg = $sms->send(
                        rawPhone: $inv->patient->phone,
                        body: $body,
                        eventType: 'payment_reminder',
                        patient: $inv->patient,
                        dedupeKey: "pay_reminder_{$inv->id}_" . now()->format('Y-m-W'),
                        respectQuietHours: true,
                        throwOnOptOut: false
                    );

                    if ($msg) {
                        $sent++;
                    }
                }
            }
        }

        $this->info("Processed SMS automations ({$sent} messages created).");

        return self::SUCCESS;
    }
}
