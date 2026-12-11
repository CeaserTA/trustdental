<?php

return [
    'origin' => env('PUBLIC_WEBSITE_ORIGIN', 'http://localhost:3000'),
    'turnstile_secret' => env('TURNSTILE_SECRET_KEY'),
    'revalidation_url' => env('WEBSITE_REVALIDATION_URL'),
    'revalidation_secret' => env('WEBSITE_REVALIDATION_SECRET'),
    'minimum_notice_minutes' => (int) env('BOOKING_MIN_NOTICE_MINUTES', 120),
    'expiration_days' => (int) env('BOOKING_EXPIRATION_DAYS', 7),
    'retention_days' => (int) env('BOOKING_RETENTION_DAYS', 90),
];
