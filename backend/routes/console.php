<?php

use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Schedule;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

// Shared-hosting-friendly database queue worker (runs via single cPanel cron)
Schedule::command('queue:work --stop-when-empty --max-time=50')
    ->everyMinute()
    ->withoutOverlapping();

// Automated daily MariaDB + private files backup at 02:00 EAT
Schedule::command('clinic:backup --keep=14')->dailyAt('02:00');

// Automated SMS appointment & payment reminders (duplicate-safe)
Schedule::command('clinic:send-sms-reminders')->hourly()->withoutOverlapping();
Schedule::command('clinic:booking-retention')->dailyAt('02:30')->timezone('Africa/Kampala')->withoutOverlapping();

// End-of-day clean-up: closes waiting_for_doctor visits 30 min after clinic closing time (never touches with_doctor)
Schedule::command('clinic:close-unseen-visits')->everyFifteenMinutes()->timezone('Africa/Kampala')->withoutOverlapping();
