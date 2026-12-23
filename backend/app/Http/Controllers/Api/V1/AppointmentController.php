<?php

namespace App\Http\Controllers\Api\V1;

use App\Enums\Role;
use App\Http\Controllers\Controller;
use App\Http\Resources\AppointmentResource;
use App\Http\Resources\VisitResource;
use App\Models\Appointment;
use App\Models\AuditLog;
use App\Models\User;
use App\Models\Visit;
use App\Services\AppointmentService;
use App\Services\ConsultationGateService;
use App\Services\DentistAvailabilityService;
use App\Services\VisitStateMachine;
use App\Support\ClinicTime;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class AppointmentController extends Controller
{
    public function __construct(
        private readonly AppointmentService $appointments,
        private readonly DentistAvailabilityService $availability,
        private readonly VisitStateMachine $visitStateMachine,
        private readonly ConsultationGateService $consultationGate,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $this->authorize('viewAny', Appointment::class);

        $query = Appointment::query()->with(['patient', 'dentist', 'visit']);

        if ($date = $request->query('date')) {
            $query->whereDate('starts_at', $date);
        }
        if ($from = $request->query('from')) {
            $query->where('starts_at', '>=', Carbon::parse($from)->startOfDay());
        }
        if ($to = $request->query('to')) {
            $query->where('starts_at', '<=', Carbon::parse($to)->endOfDay());
        }
        if ($dentistId = $request->query('dentist_id')) {
            $query->where('dentist_id', (int) $dentistId);
        }
        if ($patientId = $request->query('patient_id')) {
            $query->where('patient_id', (int) $patientId);
        }
        if ($status = $request->query('status')) {
            $query->where('status', $status);
        }
        $nowWall = $this->availability->clinicNow()->toDateTimeString();
        if (filter_var($request->query('past_open'), FILTER_VALIDATE_BOOLEAN)) {
            $query->whereIn('status', ['scheduled', 'confirmed'])
                ->where('ends_at', '<', $nowWall);
        }
        if ($search = trim((string) $request->query('search', ''))) {
            $query->where(function ($q) use ($search) {
                $q->where('reason', 'like', "%{$search}%")
                    ->orWhereHas('patient', function ($pq) use ($search) {
                        $pq->where('first_name', 'like', "%{$search}%")
                            ->orWhere('last_name', 'like', "%{$search}%")
                            ->orWhere('patient_number', 'like', "%{$search}%");
                    });
            });
        }

        $query->orderBy('starts_at');

        $perPage = min(max((int) $request->query('per_page', 50), 1), 200);
        $paginator = $query->paginate($perPage);

        $pastOpenCount = Appointment::query()
            ->whereIn('status', ['scheduled', 'confirmed'])
            ->where('ends_at', '<', $nowWall)
            ->count();

        return response()->json([
            'data' => AppointmentResource::collection($paginator->items())->resolve($request),
            'meta' => [
                'current_page' => $paginator->currentPage(),
                'per_page' => $paginator->perPage(),
                'total' => $paginator->total(),
                'last_page' => $paginator->lastPage(),
                'past_open_count' => $pastOpenCount,
            ],
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $this->authorize('create', Appointment::class);

        $data = $request->validate([
            'patient_id' => ['required', 'integer', 'exists:patients,id'],
            'dentist_id' => ['required', 'integer', 'exists:users,id'],
            'starts_at' => ['required', 'date'],
            'ends_at' => ['required', 'date', 'after:starts_at'],
            'reason' => ['required', 'string', 'max:255'],
            'notes' => ['nullable', 'string'],
            'override_shift' => ['sometimes', 'boolean'],
            'override_reason' => ['nullable', 'string', 'max:500'],
        ]);

        $startsAt = AppointmentService::calendarInput($data['starts_at']);
        $endsAt = AppointmentService::calendarInput($data['ends_at']);
        $clinicStart = DentistAvailabilityService::fromInput($data['starts_at']);
        $clinicEnd = DentistAvailabilityService::fromInput($data['ends_at']);
        $durationMinutes = max(15, (int) $startsAt->diffInMinutes($endsAt));

        return $this->appointments->withScheduleLock([(int) $data['dentist_id']], function () use ($data, $startsAt, $endsAt, $clinicStart, $clinicEnd, $durationMinutes, $request) {
            $dentist = User::findOrFail((int) $data['dentist_id']);
            [$overrideReason, $overrideResponse] = $this->enforceShiftAvailability(
                $request->user(),
                $dentist,
                $clinicStart,
                $clinicEnd,
                null,
                (bool) ($data['override_shift'] ?? false),
                $data['override_reason'] ?? null
            );
            if ($overrideResponse !== null) {
                return $overrideResponse;
            }

            if ($conflict = $this->appointments->findOverlap((int) $data['dentist_id'], $startsAt, $endsAt, lock: true)) {
                return $this->conflictResponse($conflict, (int) $data['dentist_id'], $startsAt, $durationMinutes);
            }

            $appointment = Appointment::create([
                'patient_id' => $data['patient_id'],
                'dentist_id' => $data['dentist_id'],
                'starts_at' => $startsAt,
                'ends_at' => $endsAt,
                'status' => 'scheduled',
                'reason' => $data['reason'],
                'notes' => $data['notes'] ?? null,
                'created_by' => $request->user()->id,
                'override_reason' => $overrideReason,
                'overridden_by' => $overrideReason !== null ? $request->user()->id : null,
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
                        'overridden_by' => $request->user()->id,
                    ],
                );
            }

            return response()->json([
                'data' => new AppointmentResource($appointment->load(['patient', 'dentist'])),
            ], 201);
        });
    }

    public function show(Appointment $appointment): JsonResponse
    {
        $this->authorize('view', $appointment);

        return response()->json([
            'data' => new AppointmentResource($appointment->load(['patient', 'dentist', 'visit'])),
        ]);
    }

    public function update(Request $request, Appointment $appointment): JsonResponse
    {
        $this->authorize('update', $appointment);

        $data = $request->validate([
            'patient_id' => ['sometimes', 'required', 'integer', 'exists:patients,id'],
            'dentist_id' => ['sometimes', 'required', 'integer', 'exists:users,id'],
            'starts_at' => ['sometimes', 'required', 'date'],
            'ends_at' => ['sometimes', 'required', 'date', 'after:starts_at'],
            'reason' => ['sometimes', 'required', 'string', 'max:255'],
            'notes' => ['nullable', 'string'],
            'override_shift' => ['sometimes', 'boolean'],
            'override_reason' => ['nullable', 'string', 'max:500'],
        ]);

        $dentistId = (int) ($data['dentist_id'] ?? $appointment->dentist_id);
        $startsAt = isset($data['starts_at']) ? AppointmentService::calendarInput($data['starts_at']) : $appointment->starts_at;
        $endsAt = isset($data['ends_at']) ? AppointmentService::calendarInput($data['ends_at']) : $appointment->ends_at;
        $clinicStart = isset($data['starts_at'])
            ? DentistAvailabilityService::fromInput($data['starts_at'])
            : DentistAvailabilityService::fromDbWallTime($appointment->starts_at);
        $clinicEnd = isset($data['ends_at'])
            ? DentistAvailabilityService::fromInput($data['ends_at'])
            : DentistAvailabilityService::fromDbWallTime($appointment->ends_at);
        abort_unless($endsAt->gt($startsAt), 422, 'End time must be after start time.');
        $durationMinutes = max(15, (int) $startsAt->diffInMinutes($endsAt));

        return $this->appointments->withScheduleLock([$appointment->dentist_id, $dentistId], function () use ($appointment, $data, $dentistId, $startsAt, $endsAt, $clinicStart, $clinicEnd, $durationMinutes, $request) {
            $current = Appointment::whereKey($appointment->id)->lockForUpdate()->firstOrFail();
            abort_if($current->dentist_id !== $appointment->dentist_id
                || ! $current->starts_at->eq($appointment->starts_at) || ! $current->ends_at->eq($appointment->ends_at), 409, 'The appointment changed. Reload it and try again.');

            $overrideReason = $current->override_reason;
            $overriddenBy = $current->overridden_by;
            $recordedNewOverride = false;

            $scheduleChanged = $dentistId !== $current->dentist_id
                || ! $startsAt->eq($current->starts_at)
                || ! $endsAt->eq($current->ends_at);

            if ($scheduleChanged && ! in_array($current->status, Appointment::INACTIVE_STATUSES, true)) {
                $dentist = User::findOrFail($dentistId);
                [$newOverrideReason, $overrideResponse] = $this->enforceShiftAvailability(
                    $request->user(),
                    $dentist,
                    $clinicStart,
                    $clinicEnd,
                    $appointment->id,
                    (bool) ($data['override_shift'] ?? false),
                    $data['override_reason'] ?? null
                );
                if ($overrideResponse !== null) {
                    return $overrideResponse;
                }
                if ($newOverrideReason !== null) {
                    $overrideReason = $newOverrideReason;
                    $overriddenBy = $request->user()->id;
                    $recordedNewOverride = true;
                } else {
                    $overrideReason = null;
                    $overriddenBy = null;
                }

                if ($conflict = $this->appointments->findOverlap($dentistId, $startsAt, $endsAt, $appointment->id, lock: true)) {
                    return $this->conflictResponse($conflict, $dentistId, $startsAt, $durationMinutes, $appointment->id);
                }
            }

            $updatePayload = collect($data)->except(['override_shift', 'override_reason'])->all();
            $current->update([
                ...$updatePayload,
                'starts_at' => $startsAt,
                'ends_at' => $endsAt,
                'override_reason' => $overrideReason,
                'overridden_by' => $overriddenBy,
            ]);

            if ($recordedNewOverride) {
                AuditLog::record(
                    action: 'schedule_override',
                    auditableType: 'Appointment',
                    auditableId: $current->id,
                    oldValues: null,
                    newValues: [
                        'dentist_id' => $current->dentist_id,
                        'starts_at' => AppointmentService::clinicIso($current->starts_at),
                        'ends_at' => AppointmentService::clinicIso($current->ends_at),
                        'override_reason' => $overrideReason,
                        'overridden_by' => $overriddenBy,
                    ],
                );
            }

            return response()->json([
                'data' => new AppointmentResource($current->load(['patient', 'dentist', 'visit'])),
            ]);
        });
    }

    public function updateStatus(Request $request, Appointment $appointment): JsonResponse
    {
        $this->authorize('updateStatus', $appointment);

        $data = $request->validate([
            'status' => ['required', Rule::in(Appointment::STATUSES)],
            'notes' => ['nullable', 'string'],
        ]);

        return $this->appointments->withScheduleLock([$appointment->dentist_id], function () use ($appointment, $data) {
            $current = Appointment::whereKey($appointment->id)->lockForUpdate()->firstOrFail();
            abort_if($current->dentist_id !== $appointment->dentist_id, 409, 'The appointment changed. Reload it and try again.');

            $this->visitStateMachine->assertDirectAppointmentTransition($current->status, $data['status']);

            if (in_array($current->status, Appointment::INACTIVE_STATUSES, true) && ! in_array($data['status'], Appointment::INACTIVE_STATUSES, true)) {
                if ($conflict = $this->appointments->findOverlap($current->dentist_id, $current->starts_at, $current->ends_at, $current->id, lock: true)) {
                    return $this->conflictResponse($conflict, $current->dentist_id, $current->starts_at, (int) $current->starts_at->diffInMinutes($current->ends_at), $current->id);
                }
            }
            $current->status = $data['status'];
            if (array_key_exists('notes', $data) && $data['notes'] !== null) {
                $current->notes = $data['notes'];
            }
            $current->save();

            return response()->json([
                'data' => new AppointmentResource($current->load(['patient', 'dentist', 'visit'])),
            ]);
        });
    }

    /**
     * Check in a scheduled or confirmed appointment for today (Africa/Kampala).
     * Creates a Visit (idempotent: if a non-cancelled visit already exists, returns it).
     */
    public function checkIn(Request $request, Appointment $appointment): JsonResponse
    {
        abort_unless(
            in_array($request->user()->role, [Role::Admin, Role::Receptionist], true),
            403
        );

        $todayKampala = ClinicTime::today()['date'];
        $apptDate = $appointment->starts_at->toDateString();
        if ($apptDate !== $todayKampala) {
            return response()->json([
                'message' => 'Only appointments scheduled for today can be checked in.',
            ], 422);
        }

        return DB::transaction(function () use ($request, $appointment) {
            $current = Appointment::whereKey($appointment->id)->lockForUpdate()->firstOrFail();

            $existingVisit = Visit::query()
                ->where('appointment_id', $current->id)
                ->where('status', '!=', Visit::STATUS_CANCELLED)
                ->first();

            if ($existingVisit) {
                if ($existingVisit->status === Visit::STATUS_LEFT_WITHOUT_BEING_SEEN) {
                    return response()->json([
                        'message' => 'This appointment was closed because the patient left without being seen.',
                    ], 409);
                }

                if (
                    $current->status !== 'checked_in'
                    && in_array($existingVisit->status, [
                        Visit::STATUS_AWAITING_CONSULTATION_FEE,
                        Visit::STATUS_WAITING_FOR_DOCTOR,
                    ], true)
                ) {
                    $current->update(['status' => 'checked_in']);
                }

                return response()->json([
                    'data' => new VisitResource($existingVisit->load([
                        'patient',
                        'dentist',
                        'appointment',
                        'consultationInvoice',
                        'consultationClearedBy',
                        'pendingWaiverRequest.requestedBy',
                    ])),
                ], 200);
            }

            if (! in_array($current->status, ['scheduled', 'confirmed'], true)) {
                return response()->json([
                    'message' => "Cannot check in appointment because its current status is '{$current->status}'.",
                ], 409);
            }

            $previousStatus = $current->status;
            $nowUtc = now();

            $visit = Visit::create([
                'patient_id' => $current->patient_id,
                'appointment_id' => $current->id,
                'dentist_id' => $current->dentist_id,
                'status' => Visit::STATUS_WAITING_FOR_DOCTOR,
                'source' => Visit::SOURCE_APPOINTMENT,
                'previous_appointment_status' => $previousStatus,
                'visited_at' => $nowUtc,
                'checked_in_at' => $nowUtc,
                'checked_in_by' => $request->user()->id,
                'chief_complaint' => $current->reason,
            ]);

            $visit = $this->consultationGate->initializeForNewVisit($visit, $request->user());

            $current->update(['status' => 'checked_in']);

            AuditLog::record(
                action: 'visit_status_changed',
                auditableType: 'Visit',
                auditableId: $visit->id,
                oldValues: ['status' => null],
                newValues: [
                    'status' => $visit->status,
                    'user_id' => $request->user()->id,
                    'reason' => null,
                ],
            );

            return response()->json([
                'data' => new VisitResource($visit->load([
                    'patient',
                    'dentist',
                    'appointment',
                    'consultationInvoice',
                    'consultationClearedBy',
                    'pendingWaiverRequest.requestedBy',
                ])),
            ], 201);
        });
    }

    public function nextFreeSlot(Request $request): JsonResponse
    {
        $user = $request->user();
        abort_unless(in_array($user->role, [Role::Admin, Role::Receptionist, Role::Dentist], true), 403);

        $data = $request->validate([
            'dentist_id' => ['required', 'integer', 'exists:users,id'],
            'date' => ['required', 'date'],
            'duration_minutes' => ['nullable', 'integer', 'min:15', 'max:240'],
        ]);

        $nowKampala = $this->availability->clinicNow();
        $preferred = Carbon::parse($data['date'], 'UTC')->setTime(8, 0, 0);
        if ($preferred->toDateString() === $nowKampala->toDateString()) {
            $nowWall = DentistAvailabilityService::toDbWallTime($nowKampala);
            if ($preferred->lt($nowWall)) {
                $preferred = $nowWall;
            }
        }
        $slot = $this->appointments->findNextFreeSlot(
            (int) $data['dentist_id'],
            $preferred,
            (int) ($data['duration_minutes'] ?? 30)
        );

        return response()->json($slot);
    }

    /**
     * @return array{0: string|null, 1: JsonResponse|null}
     */
    private function enforceShiftAvailability(
        User $actor,
        User $dentist,
        \Carbon\CarbonImmutable $startsAt,
        \Carbon\CarbonImmutable $endsAt,
        ?int $excludeAppointmentId,
        bool $overrideRequested,
        ?string $overrideReason
    ): array {
        $check = $this->availability->checkAvailability(
            $dentist,
            $startsAt,
            $endsAt,
            $excludeAppointmentId,
            checkOverlap: false
        );

        if ($check['available']) {
            return [null, null];
        }

        $canOverride = $this->availability->isCodeOverridable($check['code'])
            && $this->availability->canUserOverride($actor);

        if ($overrideRequested) {
            if (! $canOverride) {
                return [null, response()->json([
                    'code' => $check['code'],
                    'message' => $check['message'],
                    'errors' => [
                        'starts_at' => [$check['message']],
                    ],
                    'can_override' => false,
                ], 422)];
            }

            $cleanReason = trim((string) ($overrideReason ?? ''));
            if ($cleanReason === '') {
                return [null, response()->json([
                    'code' => 'override_reason_required',
                    'message' => 'A reason is required to override a dentist\'s schedule.',
                    'errors' => [
                        'override_reason' => ['A reason is required to override a dentist\'s schedule.'],
                    ],
                    'can_override' => true,
                ], 422)];
            }

            return [$cleanReason, null];
        }

        return [null, response()->json([
            'code' => $check['code'],
            'message' => $check['message'],
            'errors' => [
                'starts_at' => [$check['message']],
            ],
            'can_override' => $canOverride,
        ], 422)];
    }

    private function conflictResponse(
        Appointment $conflict,
        int $dentistId,
        Carbon $preferredStart,
        int $durationMinutes,
        ?int $excludeId = null
    ): JsonResponse {
        $dentist = User::find($dentistId);
        $dentistName = $dentist?->name ?? 'The selected dentist';

        return response()->json([
            'message' => sprintf(
                '%s already has an appointment from %s to %s.',
                $dentistName,
                $conflict->starts_at->format('H:i'),
                $conflict->ends_at->format('H:i')
            ),
            'errors' => [
                'starts_at' => ['Selected time overlaps with an existing appointment.'],
            ],
            'next_free_slot' => $this->appointments->findNextFreeSlot(
                $dentistId,
                $preferredStart,
                $durationMinutes,
                $excludeId
            ),
        ], 409);
    }
}
