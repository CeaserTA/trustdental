<?php

/**
 * Verpex shared-hosting front controller for Laravel API routes (/api/*, /sanctum/*, /up).
 * Keeps the entire Laravel application, .env, and private patient files outside public_html.
 */

use Illuminate\Foundation\Application;
use Illuminate\Http\Request;

define('LARAVEL_START', microtime(true));

// Resolve ~/trustdental/backend dynamically from the cPanel user's home directory
$homeDir = $_SERVER['HOME'] ?? dirname(__DIR__, 2);
$backendPath = rtrim($homeDir, '/') . '/trustdental/backend';

if (! is_dir($backendPath)) {
    // Fallback when domain docroot is ~/public_html (one level below home)
    $backendPath = dirname(__DIR__, 2) . '/trustdental/backend';
}

if (file_exists($maintenance = $backendPath . '/storage/framework/maintenance.php')) {
    require $maintenance;
}

require $backendPath . '/vendor/autoload.php';

/** @var Application $app */
$app = require_once $backendPath . '/bootstrap/app.php';

$app->handleRequest(Request::capture());
