<?php

/**
 * Verpex shared-hosting front controller for Laravel routes (/api/*, /sanctum/*, /up).
 * Placed in the domain document root (not inside an /api/ subfolder) so Laravel receives
 * the full REQUEST_URI (/api/v1/..., /sanctum/csrf-cookie) without Apache stripping /api.
 */

use Illuminate\Foundation\Application;
use Illuminate\Http\Request;

define('LARAVEL_START', microtime(true));

$homeDir = $_SERVER['HOME'] ?? dirname(__DIR__);
$backendPath = rtrim($homeDir, '/') . '/trustdental/backend';

if (! is_dir($backendPath)) {
    $backendPath = dirname(__DIR__) . '/trustdental/backend';
}

if (file_exists($maintenance = $backendPath . '/storage/framework/maintenance.php')) {
    require $maintenance;
}

require $backendPath . '/vendor/autoload.php';

/** @var Application $app */
$app = require_once $backendPath . '/bootstrap/app.php';

$app->handleRequest(Request::capture());
