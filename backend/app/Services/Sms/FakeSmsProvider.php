<?php

namespace App\Services\Sms;

use App\Contracts\SmsProvider;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;

class FakeSmsProvider implements SmsProvider
{
    public function send(string $phone, string $body): array
    {
        Log::info('[FakeSmsProvider] Sending SMS', ['phone' => $phone, 'body' => $body]);

        // Deterministic failure trigger for testing resend flows
        if (str_ends_with($phone, '0000')) {
            return [
                'status' => 'failed',
                'provider_message_id' => null,
                'error' => 'Simulated carrier delivery failure (test number ending in 0000).',
            ];
        }

        return [
            'status' => 'sent',
            'provider_message_id' => 'FAKE-' . strtoupper(Str::random(10)),
            'error' => null,
        ];
    }
}
