<?php

use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Schedule;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

// Automated daily MariaDB + private files backup at 02:00 EAT
Schedule::command('clinic:backup --keep=14')->dailyAt('02:00');
