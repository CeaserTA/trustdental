<?php

use App\Http\Controllers\Api\V1\AppointmentController;
use App\Http\Controllers\Api\V1\AuditLogController;
use App\Http\Controllers\Api\V1\AuthController;
use App\Http\Controllers\Api\V1\PatientController;
use App\Http\Controllers\Api\V1\PatientFileController;
use App\Http\Controllers\Api\V1\SettingController;
use App\Http\Controllers\Api\V1\TreatmentPlanController;
use App\Http\Controllers\Api\V1\UserController;
use App\Http\Controllers\Api\V1\VisitController;
use Illuminate\Support\Facades\Route;

Route::prefix('v1')->group(function () {
    // Public auth routes
    Route::post('/auth/login', [AuthController::class, 'login']);
    Route::post('/auth/forgot-password', [AuthController::class, 'forgotPassword']);
    Route::post('/auth/reset-password', [AuthController::class, 'resetPassword']);

    // Authenticated routes
    Route::middleware('auth:sanctum')->group(function () {
        Route::post('/auth/logout', [AuthController::class, 'logout']);
        Route::get('/auth/me', [AuthController::class, 'me']);
        Route::put('/auth/password', [AuthController::class, 'changePassword']);

        // Dentists dropdown (any authenticated staff)
        Route::get('/dentists', [UserController::class, 'dentists']);

        // Users CRUD (Admin only via UserPolicy)
        Route::get('/users', [UserController::class, 'index']);
        Route::post('/users', [UserController::class, 'store']);
        Route::get('/users/{user}', [UserController::class, 'show']);
        Route::put('/users/{user}', [UserController::class, 'update']);
        Route::post('/users/{user}/deactivate', [UserController::class, 'deactivate']);
        Route::post('/users/{user}/activate', [UserController::class, 'activate']);
        Route::post('/users/{user}/reset-password', [UserController::class, 'resetPassword']);

        // Settings
        Route::get('/settings', [SettingController::class, 'show']);
        Route::put('/settings', [SettingController::class, 'update']);

        // Audit logs (Admin: all; Accountant: financial only)
        Route::get('/audit-logs', [AuditLogController::class, 'index']);

        // Patients & histories
        Route::post('/patients/check-duplicate', [PatientController::class, 'checkDuplicate']);
        Route::get('/patients', [PatientController::class, 'index']);
        Route::post('/patients', [PatientController::class, 'store']);
        Route::get('/patients/{patient}', [PatientController::class, 'show']);
        Route::put('/patients/{patient}', [PatientController::class, 'update']);
        Route::delete('/patients/{patient}', [PatientController::class, 'destroy']);

        Route::get('/patients/{patient}/emergency-contacts', [PatientController::class, 'emergencyContacts']);
        Route::post('/patients/{patient}/emergency-contacts', [PatientController::class, 'storeEmergencyContact']);
        Route::put('/patients/{patient}/emergency-contacts/{contact}', [PatientController::class, 'updateEmergencyContact']);
        Route::delete('/patients/{patient}/emergency-contacts/{contact}', [PatientController::class, 'destroyEmergencyContact']);

        Route::get('/patients/{patient}/medical-history', [PatientController::class, 'showMedicalHistory']);
        Route::put('/patients/{patient}/medical-history', [PatientController::class, 'upsertMedicalHistory']);
        Route::get('/patients/{patient}/dental-history', [PatientController::class, 'showDentalHistory']);
        Route::put('/patients/{patient}/dental-history', [PatientController::class, 'upsertDentalHistory']);

        // Appointments
        Route::get('/appointments/next-free-slot', [AppointmentController::class, 'nextFreeSlot']);
        Route::get('/appointments', [AppointmentController::class, 'index']);
        Route::post('/appointments', [AppointmentController::class, 'store']);
        Route::get('/appointments/{appointment}', [AppointmentController::class, 'show']);
        Route::put('/appointments/{appointment}', [AppointmentController::class, 'update']);
        Route::patch('/appointments/{appointment}/status', [AppointmentController::class, 'updateStatus']);

        // Clinical records: Visits, Treatment Plans, Patient Files (Accountant gets 403)
        Route::get('/patients/{patient}/visits', [VisitController::class, 'index']);
        Route::post('/patients/{patient}/visits', [VisitController::class, 'store']);
        Route::get('/visits/{visit}', [VisitController::class, 'show']);
        Route::put('/visits/{visit}', [VisitController::class, 'update']);

        Route::get('/patients/{patient}/treatment-plans', [TreatmentPlanController::class, 'index']);
        Route::post('/patients/{patient}/treatment-plans', [TreatmentPlanController::class, 'store']);
        Route::put('/treatment-plans/{treatmentPlan}', [TreatmentPlanController::class, 'update']);
        Route::post('/treatment-plans/{treatmentPlan}/items', [TreatmentPlanController::class, 'addItem']);
        Route::patch('/treatment-plan-items/{item}/complete', [TreatmentPlanController::class, 'completeItem']);
        Route::patch('/treatment-plan-items/{item}/cancel', [TreatmentPlanController::class, 'cancelItem']);

        Route::get('/patients/{patient}/files', [PatientFileController::class, 'index']);
        Route::post('/patients/{patient}/files', [PatientFileController::class, 'store']);
        Route::get('/files/{file}/download', [PatientFileController::class, 'download']);
        Route::delete('/files/{file}', [PatientFileController::class, 'destroy']);
    });
});
