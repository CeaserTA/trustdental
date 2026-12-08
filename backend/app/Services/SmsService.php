<?php

namespace App\Services;

use App\Contracts\SmsProvider;
use App\Models\Patient;
use App\Models\SmsMessage;
use App\Models\User;
use Symfony\Component\HttpKernel\Exception\HttpException;

class SmsService
{
    public function __construct(private readonly SmsProvider $provider) {}

    /**
     * Normalize Ugandan mobile numbers to E.164 (+2567XXXXXXXX).
     */
    public function normalizeUgandaPhone(string $raw): string
    {
        $digits = preg_replace('/\D+/', '', $raw) ?? '';

        if (str_starts_with($digits, '256') && strlen($digits) === 12) {
            return '+' . $digits;
        }
        if (str_starts_with($digits, '0') && strlen($digits) === 10) {
            return '+256' . substr($digits, 1);
        }
        if (strlen($digits) === 9 && str_starts_with($digits, '7')) {
            return '+256' . $digits;
        }

        if (str_starts_with($raw, '+')) {
            return '+' . $digits;
        }

        return '+' . $digits;
    }

    public function renderTemplate(string $templateBody, array $variables): string
    {
        $result = $templateBody;
        foreach ($variables as $key => $value) {
            $result = str_replace('{' . $key . '}', (string) $value, $result);
        }

        return $result;
    }

    /**
     * Send an SMS respecting patient opt-out, duplicate prevention, and optional quiet hours (21:00-07:00).
     */
    public function send(
        string $rawPhone,
        string $body,
        string $eventType = 'manual',
        ?Patient $patient = null,
        ?User $actor = null,
        ?string $dedupeKey = null,
        bool $respectQuietHours = false,
        bool $throwOnOptOut = true
    ): ?SmsMessage {
        if ($patient && $patient->sms_opt_out) {
            if ($throwOnOptOut) {
                throw new HttpException(422, 'This patient has opted out of SMS messages.');
            }

            return null;
        }

        if ($dedupeKey && SmsMessage::where('dedupe_key', $dedupeKey)->exists()) {
            return null;
        }

        $phone = $this->normalizeUgandaPhone($rawPhone);

        // Quiet hours (21:00 - 07:00 EAT) for automated messages: queue instead of sending immediately
        $hour = (int) now()->format('G');
        if ($respectQuietHours && ($hour >= 21 || $hour < 7)) {
            return SmsMessage::create([
                'patient_id' => $patient?->id,
                'phone' => $phone,
                'body' => $body,
                'event_type' => $eventType,
                'status' => 'queued',
                'dedupe_key' => $dedupeKey,
                'created_by' => $actor?->id,
            ]);
        }

        $result = $this->provider->send($phone, $body);

        return SmsMessage::create([
            'patient_id' => $patient?->id,
            'phone' => $phone,
            'body' => $body,
            'event_type' => $eventType,
            'status' => $result['status'],
            'provider_message_id' => $result['provider_message_id'],
            'error' => $result['error'],
            'dedupe_key' => $dedupeKey,
            'sent_at' => $result['status'] === 'sent' ? now() : null,
            'created_by' => $actor?->id,
        ]);
    }

    public function resend(SmsMessage $message, ?User $actor = null): SmsMessage
    {
        if ($message->patient && $message->patient->sms_opt_out) {
            throw new HttpException(422, 'This patient has opted out of SMS messages.');
        }

        $result = $this->provider->send($message->phone, $message->body);

        $message->update([
            'status' => $result['status'],
            'provider_message_id' => $result['provider_message_id'],
            'error' => $result['error'],
            'sent_at' => $result['status'] === 'sent' ? now() : $message->sent_at,
            'created_by' => $actor?->id ?? $message->created_by,
        ]);

        return $message->fresh(['patient', 'createdBy']);
    }
}
