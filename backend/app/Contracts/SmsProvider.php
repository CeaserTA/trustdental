<?php

namespace App\Contracts;

interface SmsProvider
{
    /**
     * Send an SMS message to an E.164 formatted phone number (e.g. +256772123456).
     *
     * @return array{status: 'sent'|'failed', provider_message_id: ?string, error: ?string}
     */
    public function send(string $phone, string $body): array;
}
