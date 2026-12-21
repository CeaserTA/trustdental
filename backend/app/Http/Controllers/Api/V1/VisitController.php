<?php

namespace App\Http\Controllers\Api\V1;

use App\Enums\Role;
use App\Http\Controllers\Controller;
use App\Http\Resources\VisitResource;
use App\Models\Appointment;
use App\Models\AuditLog;
use App\Models\Patient;
use App\Models\Setting;
use App\Models\User;
use App\Models\Visit;
use App\Services\AppointmentService;
use App\Services\DentistAvailabilityService;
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
    ) {}

    public function index(Request $request, Patient $patient): JsonResponse
    {
        $this->authorize('viewAny', Visit::class);

        $query = $patient->visits()
            ->with(['patient', 'dentist', 'appointment'])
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
            'data' => new VisitResource($visit->load(['patient', 'dentist', 'appointment'])),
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
            'data' => new VisitResource($visit->fresh()->load(['patient', 'dentist', 'appointment'])),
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
                    'status' => Visit::STATUS_WAITING_FOR_DOCTOR,
                    'user_id' => $user->id,
                    'reason' => 'Walk-in check-in',
                ],
            );

            return $visit->load(['patient', 'dentist', 'appointment']);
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
            ->with(['patient', 'dentist', 'appointment'])
            ->whereBetween('checked_in_at', [$startUtc->toDateTimeString(), $endUtc->toDateTimeString()]);

        if ($user->role === Role::Dentist) {
            $visits = (clone $baseQuery)
                ->where('dentist_id', $user->id)
                ->whereIn('status', [Visit::STATUS_WAITING_FOR_DOCTOR, Visit::STATUS_WITH_DOCTOR])
                ->get()
                ->sortBy(fn (Visit $v) => [
                    $v->status === Visit::STATUS_WAITING_FOR_DOCTOR ? 0 : 1,
                    $v->checked_in_at?->timestamp ?? 0,
                ])
                ->values();

            $counts = [
                Visit::STATUS_WAITING_FOR_DOCTOR => $visits->where('status', Visit::STATUS_WAITING_FOR_DOCTOR)->count(),
                Visit::STATUS_WITH_DOCTOR => $visits->where('status', Visit::STATUS_WITH_DOCTOR)->count(),
            ];

            return response()->json([
                'data' => VisitResource::collection($visits)->resolve($request),
                'meta' => [
                    'date' => $date,
                    'clinic_now' => ClinicTime::now()->toIso8601String(),
                    'counts' => $counts,
                    'on_duty_dentists' => [],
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
            Visit::STATUS_WAITING_FOR_DOCTOR => 0,
            Visit::STATUS_WITH_DOCTOR => 1,
            Visit::STATUS_READY_FOR_BILLING => 2,
            Visit::STATUS_AWAITING_PAYMENT => 3,
            Visit::STATUS_AWAITING_MEDICINE => 4,
            Visit::STATUS_COMPLETED => 5,
            Visit::STATUS_LEFT_WITHOUT_BEING_SEEN => 6,
            Visit::STATUS_CANCELLED => 7,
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

        return response()->json([
            'data' => VisitResource::collection($ordered)->resolve($request),
            'meta' => [
                'date' => $date,
                'clinic_now' => $nowKampala->toIso8601String(),
                'counts' => $counts,
                'walk_in_cutoff_minutes' => $walkInCutoffMinutes,
                'on_duty_dentists' => $onDutyDentists,
                'clinic_status_message' => $clinicStatusMessage,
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
        $updated = $this->stateMachine->transition($visit, Visit::STATUS_READY_FOR_BILLING, $request->user());

        return response()->json(['data' => new VisitResource($updated)]);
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

        if ($visit->status !== Visit::STATUS_WAITING_FOR_DOCTOR) {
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

            return $locked->fresh(['patient', 'dentist', 'appointment']);
        });

        return response()->json(['data' => new VisitResource($updated)]);
    }
}
