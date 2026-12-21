<?php

namespace App\Http\Controllers\Api\V1;

use App\Enums\Role;
use App\Http\Controllers\Controller;
use App\Http\Resources\AppointmentResource;
use App\Http\Resources\AuditLogResource;
use App\Http\Resources\ExpenseResource;
use App\Http\Resources\InvoiceResource;
use App\Http\Resources\PaymentResource;
use App\Models\Appointment;
use App\Models\AuditLog;
use App\Models\Expense;
use App\Models\Invoice;
use App\Models\Patient;
use App\Models\Payment;
use App\Models\TreatmentPlan;
use App\Services\DashboardAnalyticsService;
use App\Services\DentistAvailabilityService;
use App\Support\ClinicTime;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class DashboardController extends Controller
{
    public function __construct(
        private readonly DentistAvailabilityService $availability,
        private readonly DashboardAnalyticsService $analytics,
    ) {}

    public function analytics(Request $request): JsonResponse
    {
        abort_unless($request->user()->role === Role::Admin, 403);

        $validated = $request->validate([
            'range' => ['sometimes', 'string', Rule::in(DashboardAnalyticsService::RANGES)],
        ]);

        return response()->json([
            'data' => $this->analytics->forRange($validated['range'] ?? 'this_month'),
        ]);
    }
    public function admin(Request $request): JsonResponse
    {
        abort_unless($request->user()->role === Role::Admin, 403);

        $clock = ClinicTime::today();
        $today = $clock['date'];
        $upcomingStart = $clock['start_kampala']->toDateTimeString();
        $upcomingEnd = $clock['start_kampala']->addDays(2)->endOfDay()->toDateTimeString();

        $upcoming = Appointment::with(['patient', 'dentist', 'visit'])
            ->where('starts_at', '>=', $upcomingStart)
            ->where('starts_at', '<=', $upcomingEnd)
            ->whereNotIn('status', Appointment::INACTIVE_STATUSES)
            ->orderBy('starts_at')
            ->limit(15)
            ->get();

        $recentActivity = AuditLog::with('user')
            ->orderByDesc('created_at')
            ->limit(10)
            ->get();

        return response()->json([
            'data' => [
                'todays_appointments_count' => Appointment::whereDate('starts_at', $today)
                    ->whereNotIn('status', Appointment::INACTIVE_STATUSES)
                    ->count(),
                'todays_revenue' => (int) Payment::whereBetween('paid_at', [
                    $clock['start_utc']->toDateTimeString(),
                    $clock['end_utc']->toDateTimeString(),
                ])->sum('amount'),
                'outstanding_balances' => (int) Invoice::where('status', '!=', 'void')
                    ->where('balance', '>', 0)
                    ->sum('balance'),
                'new_patients_this_month' => Patient::where('created_at', '>=', $clock['month_start_utc']->toDateTimeString())->count(),
                'upcoming_appointments' => AppointmentResource::collection($upcoming)->resolve($request),
                'dentists_on_duty_today' => $this->availability->dentistsOnDutyToday(),
                'recent_activity' => AuditLogResource::collection($recentActivity)->resolve($request),
            ],
        ]);
    }

    public function dentist(Request $request): JsonResponse
    {
        abort_unless($request->user()->role === Role::Dentist, 403);

        $clock = ClinicTime::today();
        $today = $clock['date'];
        $dentistId = $request->user()->id;

        $queue = Appointment::with(['patient', 'dentist', 'visit'])
            ->where('dentist_id', $dentistId)
            ->whereDate('starts_at', $today)
            ->whereNotIn('status', Appointment::INACTIVE_STATUSES)
            ->orderBy('starts_at')
            ->get();

        $upcoming = Appointment::with(['patient', 'dentist', 'visit'])
            ->where('dentist_id', $dentistId)
            ->where('starts_at', '>=', $clock['start_kampala']->toDateTimeString())
            ->where('starts_at', '<=', $clock['start_kampala']->addDays(2)->endOfDay()->toDateTimeString())
            ->whereNotIn('status', Appointment::INACTIVE_STATUSES)
            ->orderBy('starts_at')
            ->limit(15)
            ->get();

        return response()->json([
            'data' => [
                'todays_queue_count' => $queue->count(),
                'patients_waiting' => $queue->where('status', 'checked_in')->count(),
                'in_progress_count' => $queue->where('status', 'in_progress')->count(),
                'pending_treatment_plans' => TreatmentPlan::where('dentist_id', $dentistId)
                    ->whereIn('status', ['proposed', 'accepted', 'in_progress'])
                    ->count(),
                'todays_queue' => AppointmentResource::collection($queue)->resolve($request),
                'upcoming_appointments' => AppointmentResource::collection($upcoming)->resolve($request),
            ],
        ]);
    }

    public function receptionist(Request $request): JsonResponse
    {
        abort_unless($request->user()->role === Role::Receptionist, 403);

        $clock = ClinicTime::today();
        $today = $clock['date'];

        $todaysAppts = Appointment::with(['patient', 'dentist', 'visit'])
            ->whereDate('starts_at', $today)
            ->whereNotIn('status', Appointment::INACTIVE_STATUSES)
            ->orderBy('starts_at')
            ->get();

        $upcoming = Appointment::with(['patient', 'dentist', 'visit'])
            ->where('starts_at', '>=', $clock['start_kampala']->toDateTimeString())
            ->where('starts_at', '<=', $clock['start_kampala']->addDays(2)->endOfDay()->toDateTimeString())
            ->whereNotIn('status', Appointment::INACTIVE_STATUSES)
            ->orderBy('starts_at')
            ->limit(15)
            ->get();

        return response()->json([
            'data' => [
                'todays_appointments_count' => $todaysAppts->count(),
                'checked_in_count' => $todaysAppts->where('status', 'checked_in')->count(),
                'awaiting_payment_count' => Invoice::where('status', '!=', 'void')
                    ->where('balance', '>', 0)
                    ->count(),
                'new_patients_this_week' => Patient::where('created_at', '>=', $clock['week_start_utc']->toDateTimeString())->count(),
                'todays_appointments' => AppointmentResource::collection($todaysAppts)->resolve($request),
                'upcoming_appointments' => AppointmentResource::collection($upcoming)->resolve($request),
                'dentists_on_duty_today' => $this->availability->dentistsOnDutyToday(),
            ],
        ]);
    }

    public function accountant(Request $request): JsonResponse
    {
        abort_unless($request->user()->role === Role::Accountant, 403);

        $clock = ClinicTime::today();
        $monthStart = $clock['month_start_date'];

        $recentPayments = Payment::with('receivedBy')
            ->orderByDesc('paid_at')
            ->limit(10)
            ->get();

        $recentExpenses = Expense::with(['category', 'recordedBy'])
            ->orderByDesc('expense_date')
            ->limit(10)
            ->get();

        $openInvoices = Invoice::with(['patient', 'items', 'payments.receivedBy'])
            ->where('status', '!=', 'void')
            ->where('balance', '>', 0)
            ->orderByDesc('balance')
            ->limit(10)
            ->get();

        return response()->json([
            'data' => [
                'todays_income' => (int) Payment::whereBetween('paid_at', [
                    $clock['start_utc']->toDateTimeString(),
                    $clock['end_utc']->toDateTimeString(),
                ])->sum('amount'),
                'this_months_income' => (int) Payment::where('paid_at', '>=', $clock['month_start_utc']->toDateTimeString())->sum('amount'),
                'this_months_expenses' => (int) Expense::whereDate('expense_date', '>=', $monthStart)->sum('amount'),
                'outstanding_balances' => (int) Invoice::where('status', '!=', 'void')
                    ->where('balance', '>', 0)
                    ->sum('balance'),
                'open_invoices' => InvoiceResource::collection($openInvoices)->resolve($request),
                'recent_payments' => PaymentResource::collection($recentPayments)->resolve($request),
                'recent_expenses' => ExpenseResource::collection($recentExpenses)->resolve($request),
            ],
        ]);
    }
}
