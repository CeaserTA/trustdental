<?php

namespace App\Http\Controllers\Api\V1;

use App\Enums\Role;
use App\Http\Controllers\Controller;
use App\Http\Resources\VisitResource;
use App\Http\Resources\WaiverRequestResource;
use App\Models\Appointment;
use App\Models\AuditLog;
use App\Models\Patient;
use App\Models\Payment;
use App\Models\Setting;
use App\Models\User;
use App\Models\Visit;
use App\Models\WaiverRequest;
use App\Services\AppointmentService;
use App\Services\ConsultationGateService;
use App\Services\DentistAvailabilityService;
use App\Services\DoctorWorkspaceService;
use App\Services\VisitStateMachine;
use App\Support\ClinicTime;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class VisitController extends Controller
{
    public function __construct(
        private readonly VisitStateMachine $stateMachine,
        private readonly DentistAvailabilityService $availability,
        private readonly ConsultationGateService $consultationGate,
        private readonly DoctorWorkspaceService $workspace,
    ) {}

    public function index(Request $request, Patient $patient): JsonResponse
    {
        $this->authorize('viewAny', Visit::class);

        $query = $patient->visits()
            ->with([
                'patient',
                'dentist',
                'appointment',
                'consultationInvoice',
                'consultationClearedBy',
                'activeInsuranceVisitForm',
                'pendingWaiverRequest.requestedBy',
                'visitServices.treatmentPlanItem',
                'prescription.items',
            ])
            ->orderByDesc('visited_at');

        if ($request->user()->role === Role::Dentist) {
            $query->where('dentist_id', $request->user()->id);
        }

        $visits = $query->get();

        return response()->json([
            'data' => VisitResource::collection($visits)->resolve($request),
        ]);
    }

    /**
     * Manual visit creation is blocked (409) for Dentist and Receptionist.
     * Kept for Admin only, with a required reason, for recording historical visits.
     */
    public function store(Request $request, Patient $patient): JsonResponse
    {
        $user = $request->user();
        abort_if($user->role === Role::Accountant, 403);

        if ($user->role !== Role::Admin) {
            return response()->json([
                'message' => 'Visits start from check-in.',
            ], 409);
        }

        $data = $request->validate([
            'appointment_id' => ['nullable', 'integer', 'exists:appointments,id'],
            'dentist_id' => ['nullable', 'integer', 'exists:users,id'],
            'visited_at' => ['required', 'date'],
            'chief_complaint' => ['required', 'string', 'max:500'],
            'diagnosis' => ['required', 'string'],
            'treatment_notes' => ['required', 'string'],
            'teeth_treated' => ['nullable', 'string', 'max:255'],
            'follow_up_date' => ['nullable', 'date'],
            'reason' => ['required', 'string', 'min:3', 'max:500'],
        ]);

        $visitedAt = Carbon::parse($data['visited_at'])->setTimezone('UTC');

        $visit = $patient->visits()->create([
            'appointment_id' => $data['appointment_id'] ?? null,
            'dentist_id' => $data['dentist_id'] ?? $user->id,
            'status' => Visit::STATUS_COMPLETED,
            'source' => ! empty($data['appointment_id']) ? Visit::SOURCE_APPOINTMENT : Visit::SOURCE_WALK_IN,
            'visited_at' => $visitedAt,
            'checked_in_at' => $visitedAt,
            'completed_at' => $visitedAt,
            'checked_in_by' => $user->id,
            'status_reason' => trim($data['reason']),
            'chief_complaint' => $data['chief_complaint'],
            'diagnosis' => $data['diagnosis'],
            'treatment_notes' => $data['treatment_notes'],
            'teeth_treated' => $data['teeth_treated'] ?? null,
            'follow_up_date' => $data['follow_up_date'] ?? null,
        ]);

        AuditLog::record(
            action: 'visit_historical_created',
            auditableType: 'Visit',
            auditableId: $visit->id,
            oldValues: null,
            newValues: [
                'status' => Visit::STATUS_COMPLETED,
                'reason' => trim($data['reason']),
                'user_id' => $user->id,
            ],
        );

        return response()->json([
            'data' => new VisitResource($visit->load(['patient', 'dentist', 'appointment'])),
        ], 201);
    }

    public function show(Request $request, Visit $visit): JsonResponse
    {
        $this->authorize('view', $visit);

        if ($request->user()->role === Role::Dentist && $visit->dentist_id !== $request->user()->id) {
            abort(403, 'You can only view your own visits.');
        }

        return response()->json([
            'data' => new VisitResource($visit->load([
                'patient',
                'dentist',
                'appointment',
                'consultationInvoice',
                'consultationClearedBy',
                'activeInsuranceVisitForm',
                'pendingWaiverRequest.requestedBy',
                'visitServices.treatmentPlanItem',
                'prescription.items',
            ])),
        ]);
    }

    /**
     * Clinical fields are editable ONLY while status is `with_doctor` (assigned Dentist or Admin).
     * After that (or before), clinical fields are locked; only Admin may edit with a required reason (audited).
     * Receptionist never edits clinical fields.
     */
    public function update(Request $request, Visit $visit): JsonResponse
    {
        $user = $request->user();
        $this->authorize('update', $visit);

        $isAssignedDentist = $user->role === Role::Dentist && $visit->dentist_id === $user->id;
        if ($user->role === Role::Dentist && ! $isAssignedDentist) {
            abort(403, 'Only the assigned dentist may edit this visit.');
        }

        $isLocked = $visit->status !== Visit::STATUS_WITH_DOCTOR;
        if ($isLocked && $user->role !== Role::Admin) {
            return response()->json([
                'message' => "Clinical notes are locked because this visit's status is '{$visit->status}'.",
            ], 409);
        }

        $rules = [
            'visited_at' => ['sometimes', 'required', 'date'],
            'chief_complaint' => ['sometimes', 'nullable', 'string', 'max:500'],
            'diagnosis' => ['sometimes', 'nullable', 'string'],
            'treatment_notes' => ['sometimes', 'nullable', 'string'],
            'teeth_treated' => ['nullable', 'string', 'max:255'],
            'follow_up_date' => ['nullable', 'date'],
            'edit_reason' => $isLocked ? ['required', 'string', 'min:3', 'max:500'] : ['nullable', 'string', 'max:500'],
        ];

        $data = $request->validate($rules);

        if (isset($data['visited_at'])) {
            $data['visited_at'] = Carbon::parse($data['visited_at'])->setTimezone('UTC');
        }

        $editReason = isset($data['edit_reason']) ? trim((string) $data['edit_reason']) : null;
        unset($data['edit_reason']);

        $before = $visit->only(['chief_complaint', 'diagnosis', 'treatment_notes', 'teeth_treated', 'follow_up_date']);
        $visit->update($data);

        if ($isLocked && $user->role === Role::Admin) {
            AuditLog::record(
                action: 'visit_clinical_admin_edit',
                auditableType: 'Visit',
                auditableId: $visit->id,
                oldValues: $before,
                newValues: [
                    ...$visit->only(['chief_complaint', 'diagnosis', 'treatment_notes', 'teeth_treated', 'follow_up_date']),
                    'edit_reason' => $editReason,
                    'user_id' => $user->id,
                ],
            );
        }

        return response()->json([
            'data' => new VisitResource($visit->fresh()->load([
                'patient',
                'dentist',
                'appointment',
                'consultationInvoice',
                'consultationClearedBy',
                'activeInsuranceVisitForm',
                'pendingWaiverRequest.requestedBy',
                'visitServices.treatmentPlanItem',
                'prescription.items',
            ])),
        ]);
    }

    /**
     * Create a walk-in visit (+ walk-in appointment) for right now in Africa/Kampala.
     * Rules: clinic open now, dentist on shift now, not on time off, not during lunch;
     * overlaps with other appointments ARE allowed because the queue manages order.
     */
    public function walkIn(Request $request): JsonResponse
    {
        $user = $request->user();
        abort_unless(in_array($user->role, [Role::Admin, Role::Receptionist], true), 403);

        $data = $request->validate([
            'patient_id' => ['required', 'integer', 'exists:patients,id'],
            'dentist_id' => ['required', 'integer', 'exists:users,id'],
            'reason' => ['nullable', 'string', 'max:255'],
            'override_shift' => ['sometimes', 'boolean'],
            'override_reason' => ['nullable', 'string', 'max:500'],
        ]);

        $dentist = User::whereKey($data['dentist_id'])
            ->where('role', Role::Dentist->value)
            ->where('is_active', true)
            ->first();
        if (! $dentist) {
            return response()->json(['message' => 'Choose an active dentist.'], 422);
        }

        $defaultMinutes = max(15, (int) (Setting::getAllAsClinicArray()['default_appointment_minutes'] ?? 30));
        $clinicStart = ClinicTime::now()->seconds(0);

        // Point-in-time on-duty check (inside clinic hours & shift, outside lunch & time off; overlaps allowed).
        $duty = $this->availability->checkOnDutyAt($dentist, $clinicStart);

        $overrideReason = null;
        if (! $duty['on_duty']) {
            $canOverride = $this->availability->isCodeOverridable($duty['code'])
                && $this->availability->canUserOverride($user);
            $overrideRequested = (bool) ($data['override_shift'] ?? false);

            if (! $overrideRequested || ! $canOverride) {
                return response()->json([
                    'code' => $duty['code'],
                    'message' => $duty['message'],
                    'errors' => ['dentist_id' => [$duty['message']]],
                    'can_override' => $canOverride,
                ], 422);
            }

            $cleanReason = trim((string) ($data['override_reason'] ?? ''));
            if ($cleanReason === '') {
                return response()->json([
                    'code' => 'override_reason_required',
                    'message' => 'A reason is required to override a dentist\'s schedule.',
                    'errors' => ['override_reason' => ['A reason is required to override a dentist\'s schedule.']],
                    'can_override' => true,
                ], 422);
            }

            $overrideReason = $cleanReason;
            $clinicHours = $this->availability->clinicHoursForDate($clinicStart->toDateString());
            $defaultEnd = $clinicStart->addMinutes($defaultMinutes);
            $clinicEnd = ($clinicHours && $clinicHours['close_at']->gt($clinicStart) && $clinicHours['close_at']->lt($defaultEnd))
                ? $clinicHours['close_at']
                : $defaultEnd;
        } else {
            if (! $duty['walk_in_allowed']) {
                return response()->json([
                    'code' => 'walk_in_cutoff',
                    'message' => $duty['walk_in_blocked_reason'],
                    'errors' => ['dentist_id' => [$duty['walk_in_blocked_reason']]],
                    'can_override' => false,
                ], 422);
            }

            $clinicEnd = $duty['capped_end_at'];
        }

        $reasonText = trim((string) ($data['reason'] ?? '')) ?: 'Walk-in visit';

        $visit = DB::transaction(function () use ($data, $dentist, $clinicStart, $clinicEnd, $reasonText, $overrideReason, $user) {
            $nowUtc = now();

            $appointment = Appointment::create([
                'patient_id' => (int) $data['patient_id'],
                'dentist_id' => $dentist->id,
                'starts_at' => DentistAvailabilityService::toDbWallTime($clinicStart),
                'ends_at' => DentistAvailabilityService::toDbWallTime($clinicEnd),
                'status' => 'checked_in',
                'is_walk_in' => true,
                'reason' => $reasonText,
                'created_by' => $user->id,
                'override_reason' => $overrideReason,
                'overridden_by' => $overrideReason !== null ? $user->id : null,
            ]);

            $visit = Visit::create([
                'patient_id' => (int) $data['patient_id'],
                'appointment_id' => $appointment->id,
                'dentist_id' => $dentist->id,
                'status' => Visit::STATUS_WAITING_FOR_DOCTOR,
                'source' => Visit::SOURCE_WALK_IN,
                'previous_appointment_status' => 'scheduled',
                'visited_at' => $nowUtc,
                'checked_in_at' => $nowUtc,
                'checked_in_by' => $user->id,
                'chief_complaint' => $reasonText,
            ]);

            $visit = $this->consultationGate->initializeForNewVisit($visit, $user);

            if ($overrideReason !== null) {
                AuditLog::record(
                    action: 'schedule_override',
                    auditableType: 'Appointment',
                    auditableId: $appointment->id,
                    oldValues: null,
                    newValues: [
                        'dentist_id' => $appointment->dentist_id,
                        'starts_at' => AppointmentService::clinicIso($appointment->starts_at),
                        'ends_at' => AppointmentService::clinicIso($appointment->ends_at),
                        'override_reason' => $overrideReason,
                        'overridden_by' => $user->id,
                        'is_walk_in' => true,
                    ],
                );
            }

            AuditLog::record(
                action: 'visit_status_changed',
                auditableType: 'Visit',
                auditableId: $visit->id,
                oldValues: ['status' => null],
                newValues: [
                    'status' => $visit->status,
                    'user_id' => $user->id,
                    'reason' => 'Walk-in check-in',
                ],
            );

            return $visit->load([
                'patient',
                'dentist',
                'appointment',
                'consultationInvoice',
                'consultationClearedBy',
                'activeInsuranceVisitForm',
                'pendingWaiverRequest.requestedBy',
            ]);
        });

        return response()->json([
            'data' => new VisitResource($visit),
        ], 201);
    }

    /**
     * Live visit queue for today (Africa/Kampala) or a specified YYYY-MM-DD date.
     * - Dentist: own visits with status waiting_for_doctor (checked_in_at ASC) then with_doctor.
     * - Receptionist & Admin: all visits for the date, counts per status, and waiting count per on-duty dentist.
     * - Accountant: 403.
     */
    public function queue(Request $request): JsonResponse
    {
        $user = $request->user();
        abort_unless(in_array($user->role, [Role::Admin, Role::Receptionist, Role::Dentist], true), 403);

        $dateParam = (string) $request->query('date', 'today');
        $date = ($dateParam === 'today' || $dateParam === '')
            ? ClinicTime::today()['date']
            : $dateParam;

        if (! preg_match('/^\d{4}-\d{2}-\d{2}$/', $date)) {
            return response()->json(['message' => 'Invalid date format. Use YYYY-MM-DD or today.'], 422);
        }

        [$startUtc, $endUtc] = ClinicTime::rangeBoundsUtc($date, $date);

        $baseQuery = Visit::query()
            ->with([
                'patient.insurances.provider',
                'dentist',
                'appointment',
                'consultationInvoice.payments',
                'treatmentInvoice.payments',
                'activeInsuranceVisitForm',
                'consultationClearedBy',
                'pendingWaiverRequest.requestedBy',
                'prescription.items',
            ])
            ->whereBetween('checked_in_at', [$startUtc->toDateTimeString(), $endUtc->toDateTimeString()]);

        if ($user->role === Role::Dentist) {
            $dentistOrder = [
                Visit::STATUS_WAITING_FOR_DOCTOR => 0,
                Visit::STATUS_WITH_DOCTOR => 1,
                Visit::STATUS_AWAITING_CONSULTATION_FEE => 2,
                Visit::STATUS_READY_FOR_BILLING => 3,
                Visit::STATUS_AWAITING_PAYMENT => 4,
                Visit::STATUS_AWAITING_MEDICINE => 5,
                Visit::STATUS_COMPLETED => 6,
            ];

            $visits = (clone $baseQuery)
                ->where('dentist_id', $user->id)
                ->whereIn('status', array_keys($dentistOrder))
                ->get()
                ->sortBy(fn (Visit $v) => [
                    $dentistOrder[$v->status] ?? 99,
                    $v->checked_in_at?->timestamp ?? 0,
                ])
                ->values();

            $counts = [
                Visit::STATUS_AWAITING_CONSULTATION_FEE => $visits->where('status', Visit::STATUS_AWAITING_CONSULTATION_FEE)->count(),
                Visit::STATUS_WAITING_FOR_DOCTOR => $visits->where('status', Visit::STATUS_WAITING_FOR_DOCTOR)->count(),
                Visit::STATUS_WITH_DOCTOR => $visits->where('status', Visit::STATUS_WITH_DOCTOR)->count(),
                Visit::STATUS_READY_FOR_BILLING => $visits->where('status', Visit::STATUS_READY_FOR_BILLING)->count(),
                Visit::STATUS_AWAITING_PAYMENT => $visits->where('status', Visit::STATUS_AWAITING_PAYMENT)->count(),
                Visit::STATUS_AWAITING_MEDICINE => $visits->where('status', Visit::STATUS_AWAITING_MEDICINE)->count(),
                Visit::STATUS_COMPLETED => $visits->where('status', Visit::STATUS_COMPLETED)->count(),
            ];

            return response()->json([
                'data' => VisitResource::collection($visits)->resolve($request),
                'meta' => [
                    'date' => $date,
                    'clinic_now' => ClinicTime::now()->toIso8601String(),
                    'counts' => $counts,
                    'on_duty_dentists' => [],
                    'needs_review_count' => 0,
                    'pending_waiver_count' => 0,
                ],
            ]);
        }

        // Receptionist / Admin
        $allDayVisits = $baseQuery->get();
        $counts = array_fill_keys(Visit::STATUSES, 0);
        foreach ($allDayVisits as $v) {
            if (isset($counts[$v->status])) {
                $counts[$v->status]++;
            }
        }

        $statusFilter = $request->query('status');
        $filtered = $allDayVisits;
        if ($statusFilter && $statusFilter !== 'all') {
            $filtered = $filtered->where('status', $statusFilter);
        }

        $statusOrder = [
            Visit::STATUS_AWAITING_CONSULTATION_FEE => 0,
            Visit::STATUS_WAITING_FOR_DOCTOR => 1,
            Visit::STATUS_WITH_DOCTOR => 2,
            Visit::STATUS_READY_FOR_BILLING => 3,
            Visit::STATUS_AWAITING_PAYMENT => 4,
            Visit::STATUS_AWAITING_MEDICINE => 5,
            Visit::STATUS_COMPLETED => 6,
            Visit::STATUS_LEFT_WITHOUT_BEING_SEEN => 7,
            Visit::STATUS_CANCELLED => 8,
        ];

        $ordered = $filtered->sortBy(fn (Visit $v) => [
            $statusOrder[$v->status] ?? 99,
            $v->checked_in_at?->timestamp ?? 0,
        ])->values();

        // Compute waiting count per dentist who is on duty at this exact instant (point-in-time)
        $nowKampala = ClinicTime::now()->seconds(0);
        $walkInCutoffMinutes = $this->availability->walkInCutoffMinutes();
        $waitingByDentist = $allDayVisits
            ->where('status', Visit::STATUS_WAITING_FOR_DOCTOR)
            ->groupBy('dentist_id')
            ->map->count();

        $activeDentists = User::query()
            ->where('role', Role::Dentist->value)
            ->where('is_active', true)
            ->orderBy('name')
            ->get();

        $onDutyDentists = [];
        $clinicStatusMessage = null;
        $clinicHours = $this->availability->clinicHoursForDate($nowKampala->toDateString());
        $lunch = $this->availability->lunchBreakForDate($nowKampala->toDateString());

        if (! $clinicHours || $nowKampala->lt($clinicHours['open_at']) || $nowKampala->gte($clinicHours['close_at'])) {
            $clinicStatusMessage = 'The clinic is currently closed.';
        } elseif ($lunch && $nowKampala->gte($lunch['start_at']) && $nowKampala->lt($lunch['end_at'])) {
            $clinicStatusMessage = sprintf('The clinic is on lunch break (%s–%s).', $lunch['start'], $lunch['end']);
        }

        foreach ($activeDentists as $d) {
            $duty = $this->availability->checkOnDutyAt($d, $nowKampala);
            if ($duty['on_duty']) {
                $onDutyDentists[] = [
                    'id' => $d->id,
                    'name' => $d->name,
                    'waiting_count' => (int) ($waitingByDentist[$d->id] ?? 0),
                    'minutes_remaining' => $duty['minutes_remaining'],
                    'boundary_at' => $duty['boundary_at']?->toIso8601String(),
                    'boundary_label' => $duty['boundary_label'],
                    'walk_in_allowed' => $duty['walk_in_allowed'],
                    'walk_in_blocked_reason' => $duty['walk_in_blocked_reason'],
                ];
            }
        }

        $needsReviewCount = $user->role === Role::Admin
            ? Visit::where('needs_admin_review', true)->count()
            : 0;
        $pendingWaiverCount = $user->role === Role::Admin
            ? WaiverRequest::where('status', WaiverRequest::STATUS_PENDING)->count()
            : 0;
        $staleOpenCount = $user->role === Role::Admin
            ? Visit::whereNotIn('status', Visit::TERMINAL_STATUSES)->where('checked_in_at', '<', now()->subDay())->count()
            : 0;
        $closedWithBalanceCount = $user->role === Role::Admin
            ? Visit::where('closed_with_balance', true)
                ->whereHas('treatmentInvoice', fn ($q) => $q->where('balance', '>', 0))
                ->count()
            : 0;

        return response()->json([
            'data' => VisitResource::collection($ordered)->resolve($request),
            'meta' => [
                'date' => $date,
                'clinic_now' => $nowKampala->toIso8601String(),
                'counts' => $counts,
                'walk_in_cutoff_minutes' => $walkInCutoffMinutes,
                'on_duty_dentists' => $onDutyDentists,
                'clinic_status_message' => $clinicStatusMessage,
                'needs_review_count' => $needsReviewCount,
                'pending_waiver_count' => $pendingWaiverCount,
                'needs_attention_count' => $needsReviewCount + $staleOpenCount + $closedWithBalanceCount,
            ],
        ]);
    }

    public function start(Request $request, Visit $visit): JsonResponse
    {
        $updated = $this->stateMachine->transition($visit, Visit::STATUS_WITH_DOCTOR, $request->user());

        return response()->json(['data' => new VisitResource($updated)]);
    }

    public function sendToBilling(Request $request, Visit $visit): JsonResponse
    {
        $user = $request->user();
        if (! in_array($user->role, [Role::Admin, Role::Dentist], true)
            || ($user->role === Role::Dentist && $visit->dentist_id !== $user->id)) {
            abort(403, 'Only the assigned dentist or Admin can send a visit to billing.');
        }

        if ($visit->status !== Visit::STATUS_WITH_DOCTOR) {
            return response()->json([
                'message' => "Cannot move visit to 'ready_for_billing' because its current status is '{$visit->status}'.",
            ], 409);
        }

        if (trim((string) $visit->diagnosis) === '') {
            return response()->json([
                'message' => 'Please record a diagnosis before sending to billing.',
                'errors' => ['diagnosis' => ['Please record a diagnosis before sending to billing.']],
            ], 422);
        }

        $visit->load(['visitServices.treatmentPlanItem', 'prescription.items']);
        $summary = $this->workspace->summarize($visit);

        if ($summary['services_count'] === 0 && $summary['medicines_count'] === 0 && ! $request->boolean('confirm_empty')) {
            return response()->json([
                'code' => 'confirm_empty_required',
                'message' => 'No services or medicines were recorded. Send anyway?',
                'summary' => $summary,
            ], 422);
        }

        $updated = $this->stateMachine->transition($visit, Visit::STATUS_READY_FOR_BILLING, $user);
        $updated->load(['visitServices.treatmentPlanItem', 'prescription.items']);

        return response()->json([
            'data' => new VisitResource($updated),
            'summary' => $this->workspace->summarize($updated),
        ]);
    }

    public function leave(Request $request, Visit $visit): JsonResponse
    {
        $data = $request->validate([
            'reason' => ['required', 'string', 'min:2', 'max:500'],
        ]);

        $updated = $this->stateMachine->transition(
            $visit,
            Visit::STATUS_LEFT_WITHOUT_BEING_SEEN,
            $request->user(),
            $data['reason']
        );

        return response()->json(['data' => new VisitResource($updated)]);
    }

    public function undoCheckIn(Request $request, Visit $visit): JsonResponse
    {
        $data = $request->validate([
            'reason' => ['required', 'string', 'min:2', 'max:500'],
        ]);

        $updated = $this->stateMachine->transition(
            $visit,
            Visit::STATUS_CANCELLED,
            $request->user(),
            $data['reason']
        );

        return response()->json(['data' => new VisitResource($updated)]);
    }

    /**
     * Reassign a waiting visit to another dentist who is currently on duty.
     * Receptionist & Admin only. Audited.
     */
    public function reassign(Request $request, Visit $visit): JsonResponse
    {
        $user = $request->user();
        abort_unless(in_array($user->role, [Role::Admin, Role::Receptionist], true), 403);

        if (! in_array($visit->status, [
            Visit::STATUS_AWAITING_CONSULTATION_FEE,
            Visit::STATUS_WAITING_FOR_DOCTOR,
        ], true)) {
            return response()->json([
                'message' => "Cannot reassign dentist because the visit's current status is '{$visit->status}'.",
            ], 409);
        }

        $data = $request->validate([
            'dentist_id' => ['required', 'integer', 'exists:users,id'],
        ]);

        $newDentist = User::whereKey($data['dentist_id'])
            ->where('role', Role::Dentist->value)
            ->where('is_active', true)
            ->first();

        if (! $newDentist) {
            return response()->json(['message' => 'Selected user is not an active dentist.'], 422);
        }

        $nowKampala = ClinicTime::now()->seconds(0);
        $duty = $this->availability->checkOnDutyAt($newDentist, $nowKampala);

        if (! $duty['on_duty']) {
            return response()->json([
                'code' => $duty['code'],
                'message' => $duty['message'],
            ], 422);
        }

        $updated = DB::transaction(function () use ($visit, $newDentist, $user) {
            $locked = Visit::whereKey($visit->id)->lockForUpdate()->firstOrFail();
            $oldDentistId = $locked->dentist_id;

            $locked->update(['dentist_id' => $newDentist->id]);

            if ($locked->appointment_id) {
                Appointment::whereKey($locked->appointment_id)->update(['dentist_id' => $newDentist->id]);
            }

            AuditLog::record(
                action: 'visit_reassigned',
                auditableType: 'Visit',
                auditableId: $locked->id,
                oldValues: ['dentist_id' => $oldDentistId],
                newValues: ['dentist_id' => $newDentist->id, 'user_id' => $user->id],
            );

            return $locked->fresh([
                'patient',
                'dentist',
                'appointment',
                'consultationInvoice',
                'consultationClearedBy',
                'activeInsuranceVisitForm',
                'pendingWaiverRequest.requestedBy',
            ]);
        });

        return response()->json(['data' => new VisitResource($updated)]);
    }

    /**
     * Preview consultation coverage split for a policy without saving anything (Receptionist, Admin).
     */
    public function previewConsultationCoverage(Request $request, Visit $visit): JsonResponse
    {
        $data = $request->validate([
            'patient_insurance_id' => ['required', 'integer', 'exists:patient_insurances,id'],
        ]);

        $preview = $this->consultationGate->previewConsultationCoverage(
            $visit,
            (int) $data['patient_insurance_id'],
            $request->user()
        );

        return response()->json(['data' => $preview]);
    }

    /**
     * Apply an eligible patient insurance policy to the consultation invoice (Receptionist, Admin).
     * Requires card_seen: true. Clears immediately if co-pay is 0; otherwise leaves awaiting_consultation_fee for co-pay payment.
     */
    public function insuranceClear(Request $request, Visit $visit): JsonResponse
    {
        $data = $request->validate([
            'patient_insurance_id' => ['required', 'integer', 'exists:patient_insurances,id'],
            'card_seen' => ['required', 'accepted'],
        ], [
            'card_seen.required' => 'Please confirm that you have seen the patient\'s insurance card.',
            'card_seen.accepted' => 'Please confirm that you have seen the patient\'s insurance card.',
        ]);

        $updated = $this->consultationGate->clearByInsurance(
            $visit,
            (int) $data['patient_insurance_id'],
            $request->user(),
            (bool) $data['card_seen']
        );

        return response()->json(['data' => new VisitResource($updated)]);
    }

    /**
     * Remove consultation insurance while visit is still awaiting_consultation_fee and unpaid.
     */
    public function removeConsultationInsurance(Request $request, Visit $visit): JsonResponse
    {
        $data = $request->validate([
            'reason' => ['required', 'string', 'min:3', 'max:500'],
        ]);

        $updated = $this->consultationGate->removeConsultationInsurance(
            $visit,
            $data['reason'],
            $request->user()
        );

        return response()->json(['data' => new VisitResource($updated)]);
    }

    /**
     * Revert a mistaken consultation insurance clearance while the visit is still waiting_for_doctor.
     */
    public function revertClearance(Request $request, Visit $visit): JsonResponse
    {
        $data = $request->validate([
            'reason' => ['required', 'string', 'min:3', 'max:500'],
        ]);

        $updated = $this->consultationGate->revertInsuranceClearance(
            $visit,
            $data['reason'],
            $request->user()
        );

        return response()->json(['data' => new VisitResource($updated)]);
    }

    /**
     * Waive consultation fee directly (Admin only).
     */
    public function waiveConsultation(Request $request, Visit $visit): JsonResponse
    {
        abort_unless($request->user()->role === Role::Admin, 403);

        $data = $request->validate([
            'reason' => ['required', 'string', 'min:5', 'max:500'],
        ]);

        $updated = $this->consultationGate->waive($visit, $data['reason'], $request->user());

        return response()->json(['data' => new VisitResource($updated)]);
    }

    /**
     * Request an emergency waiver for a visit awaiting consultation fee (Receptionist, Dentist, Admin).
     */
    public function requestWaiver(Request $request, Visit $visit): JsonResponse
    {
        abort_unless(
            in_array($request->user()->role, [Role::Admin, Role::Receptionist, Role::Dentist], true),
            403
        );

        $data = $request->validate([
            'reason' => ['required', 'string', 'min:3', 'max:500'],
        ]);

        $waiverRequest = $this->consultationGate->requestWaiver($visit, $data['reason'], $request->user());

        return response()->json([
            'data' => new WaiverRequestResource($waiverRequest),
        ], 201);
    }

    /**
     * Paid-but-left visits that need Admin review (Admin only).
     */
    public function needingReview(Request $request): JsonResponse
    {
        abort_unless($request->user()->role === Role::Admin, 403);

        $visits = Visit::query()
            ->with(['patient', 'dentist', 'consultationInvoice.payments'])
            ->where('needs_admin_review', true)
            ->orderByDesc('left_at')
            ->get();

        $rows = $visits->map(function (Visit $visit) {
            $invoice = $visit->consultationInvoice;
            $positivePayment = $invoice?->payments
                ?->filter(fn (Payment $p) => $p->amount > 0)
                ->sortByDesc('paid_at')
                ->first();

            return [
                'visit_id' => $visit->id,
                'patient_id' => $visit->patient_id,
                'patient_name' => $visit->patient?->full_name ?? '',
                'patient_number' => $visit->patient?->patient_number ?? '',
                'dentist_name' => $visit->dentist?->name ?? '',
                'date' => ($visit->left_at ?? $visit->checked_in_at)?->copy()->setTimezone(ClinicTime::ZONE)->toIso8601String(),
                'invoice_id' => $invoice?->id,
                'invoice_number' => $invoice?->invoice_number,
                'amount_paid' => $invoice ? (int) $invoice->amount_paid : 0,
                'payment_id' => $positivePayment?->id,
                'receipt_number' => $positivePayment?->receipt_number,
                'review_note' => $visit->review_note,
            ];
        })->values()->all();

        return response()->json([
            'data' => $rows,
            'meta' => [
                'count' => count($rows),
            ],
        ]);
    }

    /**
     * Resolve a paid-but-left Admin review item with a note (Admin only).
     */
    public function resolveReview(Request $request, Visit $visit): JsonResponse
    {
        abort_unless($request->user()->role === Role::Admin, 403);

        $data = $request->validate([
            'note' => ['required', 'string', 'min:3', 'max:500'],
        ]);

        $updated = $this->consultationGate->resolveAdminReview($visit, $data['note'], $request->user());

        return response()->json(['data' => new VisitResource($updated)]);
    }
}
