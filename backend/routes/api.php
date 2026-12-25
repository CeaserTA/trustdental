<?php

use App\Http\Controllers\Api\V1\AppointmentController;
use App\Http\Controllers\Api\V1\BookingRequestController;
use App\Http\Controllers\Api\V1\AuditLogController;
use App\Http\Controllers\Api\V1\AuthController;
use App\Http\Controllers\Api\V1\DashboardController;
use App\Http\Controllers\Api\V1\DentistScheduleController;
use App\Http\Controllers\Api\V1\DoctorWorkspaceController;
use App\Http\Controllers\Api\V1\ExpenseController;
use App\Http\Controllers\Api\V1\InsuranceVisitFormController;
use App\Http\Controllers\Api\V1\InvoiceController;
use App\Http\Controllers\Api\V1\PatientController;
use App\Http\Controllers\Api\V1\PatientFileController;
use App\Http\Controllers\Api\V1\ReportController;
use App\Http\Controllers\Api\V1\ServiceAndInsuranceController;
use App\Http\Controllers\Api\V1\SettingController;
use App\Http\Controllers\Api\V1\ShiftTemplateController;
use App\Http\Controllers\Api\V1\SmsController;
use App\Http\Controllers\Api\V1\TreatmentPlanController;
use App\Http\Controllers\Api\V1\UserController;
use App\Http\Controllers\Api\V1\VisitBillingController;
use App\Http\Controllers\Api\V1\VisitController;
use App\Http\Controllers\Api\V1\WaiverRequestController;
use App\Http\Controllers\Api\V1\PublicWebsiteController;
use App\Http\Controllers\Api\V1\WebsiteAdminController;
use App\Http\Middleware\RequireWebsiteAdmin;
use Illuminate\Support\Facades\Route;
use Laravel\Sanctum\Http\Middleware\EnsureFrontendRequestsAreStateful;

Route::prefix('v1')->group(function () {
    Route::prefix('public')->withoutMiddleware(EnsureFrontendRequestsAreStateful::class)->group(function () {
        Route::get('site', [PublicWebsiteController::class, 'site']);
        Route::get('media/{media}', [PublicWebsiteController::class, 'media'])->name('website.media');
        Route::get('availability', [PublicWebsiteController::class, 'availability']);
        Route::post('booking-requests', [PublicWebsiteController::class, 'submit']);
    });
    // Public auth routes
    Route::post('/auth/login', [AuthController::class, 'login']);
    Route::post('/auth/forgot-password', [AuthController::class, 'forgotPassword']);
    Route::post('/auth/reset-password', [AuthController::class, 'resetPassword']);

    // Authenticated routes
    Route::middleware('auth:sanctum')->group(function () {
        Route::prefix('booking-requests')->controller(BookingRequestController::class)->group(function () {
            Route::get('/', 'index');
            Route::get('{booking}', 'show');
            Route::post('{booking}/confirm', 'confirm');
            Route::post('{booking}/propose', 'propose');
            Route::post('{booking}/decline', 'decline');
            Route::post('{booking}/spam', 'spam');
        });
        Route::prefix('website')->middleware(RequireWebsiteAdmin::class)->controller(WebsiteAdminController::class)->group(function () {
            Route::get('settings', 'settings');
            Route::put('settings', 'saveSettings');
            Route::put('services/{service}', 'service');
            Route::put('dentists/{dentist}', 'dentist');
            Route::put('insurance-providers/{provider}', 'insurer');
            Route::get('faqs', 'faqs');
            Route::post('faqs', 'createFaq');
            Route::put('faqs/reorder', 'reorderFaqs');
            Route::put('faqs/{faq}', 'editFaq');
            Route::delete('faqs/{faq}', 'deleteFaq');
            Route::get('media', 'media');
            Route::post('media', 'upload');
            Route::put('media/{media}', 'editMedia');
            Route::delete('media/{media}', 'deleteMedia');
        });
        Route::post('/auth/logout', [AuthController::class, 'logout']);
        Route::get('/auth/me', [AuthController::class, 'me']);
        Route::put('/auth/password', [AuthController::class, 'changePassword']);

        // Dentists dropdown (any authenticated staff)
        Route::get('/dentists', [UserController::class, 'dentists']);

        // Users CRUD (Admin only via UserPolicy)
        Route::get('/users/pending-invites', [UserController::class, 'pendingInvites']);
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
        Route::get('/patients/summary', [PatientController::class, 'summary']);
        Route::get('/patients/insights', [PatientController::class, 'insights']);
        Route::get('/patients/data-quality', [PatientController::class, 'dataQuality']);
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
        Route::post('/appointments/{appointment}/check-in', [AppointmentController::class, 'checkIn']);

        // Shift Templates & Dentist Schedules
        Route::get('/shift-templates', [ShiftTemplateController::class, 'index']);
        Route::post('/shift-templates', [ShiftTemplateController::class, 'store']);
        Route::put('/shift-templates/{template}', [ShiftTemplateController::class, 'update']);
        Route::delete('/shift-templates/{template}', [ShiftTemplateController::class, 'destroy']);

        Route::prefix('schedules')->controller(DentistScheduleController::class)->group(function () {
            Route::get('/dentists', 'index');
            Route::put('/dentists/{dentist}/weekly', 'updateWeekly');
            Route::put('/dentists/{dentist}/mode', 'updateMode');
            Route::get('/roster', 'roster');
            Route::put('/roster', 'upsertRoster');
            Route::post('/roster/copy-previous-week', 'copyPreviousWeek');
            Route::get('/time-off', 'listTimeOff');
            Route::post('/time-off', 'storeTimeOff');
            Route::put('/time-off/{timeOff}', 'updateTimeOff');
            Route::delete('/time-off/{timeOff}', 'destroyTimeOff');
            Route::get('/availability/check', 'checkAvailability');
            Route::get('/on-duty', 'onDuty');
            Route::get('/calendar-overlay', 'calendarOverlay');
            Route::get('/on-duty-today', 'onDutyToday');
        });

        // Clinical records: Visits, Treatment Plans, Patient Files (Accountant gets 403)
        Route::get('/visits/queue', [VisitController::class, 'queue']);
        Route::get('/visits/needing-review', [VisitController::class, 'needingReview']);
        Route::get('/visits/needs-attention', [VisitBillingController::class, 'needsAttention']);
        Route::post('/visits/walk-in', [VisitController::class, 'walkIn']);
        Route::post('/visits/{visit}/start', [VisitController::class, 'start']);
        Route::post('/visits/{visit}/send-to-billing', [VisitController::class, 'sendToBilling']);
        Route::post('/visits/{visit}/return-to-doctor', [VisitBillingController::class, 'returnToDoctor']);
        Route::post('/visits/{visit}/close-with-balance', [VisitBillingController::class, 'closeWithBalance']);
        Route::get('/visits/{visit}/bill', [VisitBillingController::class, 'showBill']);
        Route::post('/visits/{visit}/billing/preview-coverage', [VisitBillingController::class, 'previewCoverage']);
        Route::post('/visits/{visit}/billing/issue', [VisitBillingController::class, 'issueBill']);
        Route::get('/visits/{visit}/insurance-form', [InsuranceVisitFormController::class, 'show']);
        Route::get('/visits/{visit}/insurance-form/pdf', [InsuranceVisitFormController::class, 'pdf']);
        Route::post('/visits/{visit}/insurance-form/mark-signed', [InsuranceVisitFormController::class, 'markSigned']);
        Route::post('/visits/{visit}/insurance-form/void', [InsuranceVisitFormController::class, 'void']);
        Route::get('/insurance-forms', [InsuranceVisitFormController::class, 'index']);
        Route::get('/insurance-forms/{form}/scan', [InsuranceVisitFormController::class, 'downloadScan']);
        Route::get('/visits/{visit}/medicines', [VisitBillingController::class, 'listMedicines']);
        Route::post('/visits/{visit}/medicines/hand-over', [VisitBillingController::class, 'handOverMedicines']);
        Route::post('/visits/{visit}/medicines/release-early', [VisitBillingController::class, 'releaseMedicinesEarly']);
        Route::get('/visits/{visit}/statement-pdf', [VisitBillingController::class, 'statementPdf']);
        Route::post('/prescription-items/{item}/not-collected', [VisitBillingController::class, 'markMedicineNotCollected']);
        Route::post('/visits/{visit}/leave', [VisitController::class, 'leave']);
        Route::post('/visits/{visit}/undo-check-in', [VisitController::class, 'undoCheckIn']);
        Route::post('/visits/{visit}/reassign', [VisitController::class, 'reassign']);
        Route::post('/visits/{visit}/consultation/preview-coverage', [VisitController::class, 'previewConsultationCoverage']);
        Route::post('/visits/{visit}/consultation/insurance-clear', [VisitController::class, 'insuranceClear']);
        Route::post('/visits/{visit}/consultation/remove-insurance', [VisitController::class, 'removeConsultationInsurance']);
        Route::post('/visits/{visit}/consultation/revert-clearance', [VisitController::class, 'revertClearance']);
        Route::post('/visits/{visit}/consultation/waive', [VisitController::class, 'waiveConsultation']);
        Route::post('/visits/{visit}/consultation/waiver-request', [VisitController::class, 'requestWaiver']);
        Route::post('/visits/{visit}/resolve-review', [VisitController::class, 'resolveReview']);
        Route::get('/patients/{patient}/visits', [VisitController::class, 'index']);
        Route::post('/patients/{patient}/visits', [VisitController::class, 'store']);
        Route::get('/visits/{visit}', [VisitController::class, 'show']);
        Route::put('/visits/{visit}', [VisitController::class, 'update']);

        // Doctor Workspace: performed services, prescriptions & A5 prescription PDF
        Route::get('/visits/{visit}/services', [DoctorWorkspaceController::class, 'listServices']);
        Route::post('/visits/{visit}/services', [DoctorWorkspaceController::class, 'addService']);
        Route::post('/visits/{visit}/services/from-plan-item', [DoctorWorkspaceController::class, 'addFromPlanItem']);
        Route::put('/visits/{visit}/services/{visitService}', [DoctorWorkspaceController::class, 'updateService']);
        Route::delete('/visits/{visit}/services/{visitService}', [DoctorWorkspaceController::class, 'deleteService']);
        Route::get('/visits/{visit}/prescription', [DoctorWorkspaceController::class, 'showPrescription']);
        Route::put('/visits/{visit}/prescription', [DoctorWorkspaceController::class, 'updatePrescription']);
        Route::post('/visits/{visit}/prescription/items', [DoctorWorkspaceController::class, 'addPrescriptionItem']);
        Route::put('/visits/{visit}/prescription/items/{item}', [DoctorWorkspaceController::class, 'updatePrescriptionItem']);
        Route::delete('/visits/{visit}/prescription/items/{item}', [DoctorWorkspaceController::class, 'deletePrescriptionItem']);
        Route::get('/prescriptions/{prescription}/pdf', [DoctorWorkspaceController::class, 'prescriptionPdf']);

        // Emergency consultation waiver requests (Admin only)
        Route::get('/waiver-requests', [WaiverRequestController::class, 'index']);
        Route::post('/waiver-requests/{waiverRequest}/approve', [WaiverRequestController::class, 'approve']);
        Route::post('/waiver-requests/{waiverRequest}/reject', [WaiverRequestController::class, 'reject']);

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

        // Services & Insurance
        Route::get('/services', [ServiceAndInsuranceController::class, 'listServices']);
        Route::post('/services', [ServiceAndInsuranceController::class, 'storeService']);
        Route::put('/services/{service}', [ServiceAndInsuranceController::class, 'updateService']);
        Route::patch('/services/{service}/out-of-stock', [ServiceAndInsuranceController::class, 'toggleOutOfStock']);
        Route::get('/insurance-providers', [ServiceAndInsuranceController::class, 'listProviders']);
        Route::post('/insurance-providers', [ServiceAndInsuranceController::class, 'storeProvider']);
        Route::put('/insurance-providers/{provider}', [ServiceAndInsuranceController::class, 'updateProvider']);
        Route::get('/insurance-providers/{provider}/service-rules', [ServiceAndInsuranceController::class, 'listProviderRules']);
        Route::post('/insurance-providers/{provider}/service-rules', [ServiceAndInsuranceController::class, 'storeProviderRule']);
        Route::put('/insurance-providers/{provider}/service-rules/{rule}', [ServiceAndInsuranceController::class, 'updateProviderRule']);
        Route::delete('/insurance-providers/{provider}/service-rules/{rule}', [ServiceAndInsuranceController::class, 'destroyProviderRule']);
        Route::get('/insurance-providers/{provider}/service-rules/resolve', [ServiceAndInsuranceController::class, 'resolveProviderRule']);
        Route::get('/patients/{patient}/insurances', [ServiceAndInsuranceController::class, 'listPatientInsurances']);
        Route::post('/patients/{patient}/insurances', [ServiceAndInsuranceController::class, 'storePatientInsurance']);
        Route::put('/patients/{patient}/insurances/{insurance}', [ServiceAndInsuranceController::class, 'updatePatientInsurance']);
        Route::post('/patients/{patient}/insurances/{insurance}/verify', [ServiceAndInsuranceController::class, 'verifyPatientInsurance']);
        Route::post('/patients/{patient}/insurances/{insurance}/reject-verification', [ServiceAndInsuranceController::class, 'rejectPatientInsuranceVerification']);

        // Billing, Invoices, Payments & Server-Side PDFs
        Route::post('/invoices/preview-coverage', [InvoiceController::class, 'previewCoverage']);
        Route::get('/invoices', [InvoiceController::class, 'index']);
        Route::post('/invoices', [InvoiceController::class, 'store']);
        Route::get('/invoices/{invoice}', [InvoiceController::class, 'show']);
        Route::post('/invoices/{invoice}/void', [InvoiceController::class, 'void']);
        Route::get('/invoices/{invoice}/pdf', [InvoiceController::class, 'pdf']);
        Route::post('/invoices/{invoice}/payments', [InvoiceController::class, 'recordPayment']);
        Route::get('/payments', [InvoiceController::class, 'listPayments']);
        Route::post('/payments/{payment}/reverse', [InvoiceController::class, 'reversePayment']);
        Route::get('/payments/{payment}/receipt-pdf', [InvoiceController::class, 'receiptPdf']);

        // Expenses & Financial Reports (Admin & Accountant only)
        Route::get('/expense-categories', [ExpenseController::class, 'categories']);
        Route::post('/expense-categories', [ExpenseController::class, 'storeCategory']);
        Route::get('/expenses', [ExpenseController::class, 'index']);
        Route::post('/expenses', [ExpenseController::class, 'store']);
        Route::put('/expenses/{expense}', [ExpenseController::class, 'update']);
        Route::delete('/expenses/{expense}', [ExpenseController::class, 'destroy']);

        Route::get('/reports/profit-loss', [ReportController::class, 'profitLoss']);
        Route::get('/reports/revenue', [ReportController::class, 'revenue']);
        Route::get('/reports/income-by-method', [ReportController::class, 'incomeByMethod']);
        Route::get('/reports/income-by-service', [ReportController::class, 'incomeByService']);
        Route::get('/reports/outstanding-balances', [ReportController::class, 'outstandingBalances']);
        Route::get('/reports/expenses-by-category', [ReportController::class, 'expensesByCategory']);
        Route::get('/reports/daily-cash-summary', [ReportController::class, 'dailyCashSummary']);
        Route::get('/reports/consultation-exceptions', [ReportController::class, 'consultationExceptions']);

        // Role-specific dashboards
        Route::get('/dashboard/analytics', [DashboardController::class, 'analytics']);
        Route::get('/dashboards/admin', [DashboardController::class, 'admin']);
        Route::get('/dashboards/dentist', [DashboardController::class, 'dentist']);
        Route::get('/dashboards/receptionist', [DashboardController::class, 'receptionist']);
        Route::get('/dashboards/accountant', [DashboardController::class, 'accountant']);

        // SMS templates, logs, automations & opt-out
        Route::get('/sms/templates', [SmsController::class, 'templates']);
        Route::post('/sms/templates', [SmsController::class, 'storeTemplate']);
        Route::put('/sms/templates/{template}', [SmsController::class, 'updateTemplate']);
        Route::get('/sms/messages', [SmsController::class, 'messages']);
        Route::post('/sms/messages', [SmsController::class, 'send']);
        Route::post('/sms/messages/{message}/resend', [SmsController::class, 'resend']);
        Route::get('/sms/automations', [SmsController::class, 'getAutomations']);
        Route::put('/sms/automations', [SmsController::class, 'updateAutomations']);
        Route::patch('/patients/{patient}/sms-opt-out', [SmsController::class, 'togglePatientOptOut']);
    });
});
