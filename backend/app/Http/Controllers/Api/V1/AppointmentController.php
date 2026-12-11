<?php

namespace App\Http\Controllers\Api\V1;

use App\Enums\Role;
use App\Http\Controllers\Controller;
use App\Http\Resources\AppointmentResource;
use App\Models\Appointment;
use App\Models\User;
use App\Services\AppointmentService;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class AppointmentController extends Controller
{
    public function __construct(private readonly AppointmentService $appointments) {}

    public function index(Request $request): JsonResponse
    {
        $this->authorize('viewAny', Appointment::class);

        $query = Appointment::query()->with(['patient', 'dentist']);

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

        return response()->json([
            'data' => AppointmentResource::collection($paginator->items())->resolve($request),
            'meta' => [
                'current_page' => $paginator->currentPage(),
                'per_page' => $paginator->perPage(),
                'total' => $paginator->total(),
                'last_page' => $paginator->lastPage(),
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
        ]);

        $startsAt = AppointmentService::calendarInput($data['starts_at']);
        $endsAt = AppointmentService::calendarInput($data['ends_at']);
        $durationMinutes = max(15, (int) $startsAt->diffInMinutes($endsAt));

        return $this->appointments->withScheduleLock([(int) $data['dentist_id']], function () use ($data, $startsAt, $endsAt, $durationMinutes, $request) {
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
            ]);

            return response()->json([
                'data' => new AppointmentResource($appointment->load(['patient', 'dentist'])),
            ], 201);
        });
    }

    public function show(Appointment $appointment): JsonResponse
    {
        $this->authorize('view', $appointment);

        return response()->json([
            'data' => new AppointmentResource($appointment->load(['patient', 'dentist'])),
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
        ]);

        $dentistId = (int) ($data['dentist_id'] ?? $appointment->dentist_id);
        $startsAt = isset($data['starts_at']) ? AppointmentService::calendarInput($data['starts_at']) : $appointment->starts_at;
        $endsAt = isset($data['ends_at']) ? AppointmentService::calendarInput($data['ends_at']) : $appointment->ends_at;
        abort_unless($endsAt->gt($startsAt), 422, 'End time must be after start time.');
        $durationMinutes = max(15, (int) $startsAt->diffInMinutes($endsAt));

        return $this->appointments->withScheduleLock([$appointment->dentist_id, $dentistId], function () use ($appointment, $data, $dentistId, $startsAt, $endsAt, $durationMinutes) {
            $current = Appointment::whereKey($appointment->id)->lockForUpdate()->firstOrFail();
            abort_if($current->dentist_id !== $appointment->dentist_id
                || ! $current->starts_at->eq($appointment->starts_at) || ! $current->ends_at->eq($appointment->ends_at), 409, 'The appointment changed. Reload it and try again.');
            if (! in_array($current->status, Appointment::INACTIVE_STATUSES, true)) {
                if ($conflict = $this->appointments->findOverlap($dentistId, $startsAt, $endsAt, $appointment->id, lock: true)) {
                    return $this->conflictResponse($conflict, $dentistId, $startsAt, $durationMinutes, $appointment->id);
                }
            }

            $current->update([
                ...$data,
                'starts_at' => $startsAt,
                'ends_at' => $endsAt,
            ]);

            return response()->json([
                'data' => new AppointmentResource($current->load(['patient', 'dentist'])),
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
                'data' => new AppointmentResource($current->load(['patient', 'dentist'])),
            ]);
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

        $preferred = Carbon::parse($data['date'])->setTime(8, 0, 0);
        $slot = $this->appointments->findNextFreeSlot(
            (int) $data['dentist_id'],
            $preferred,
            (int) ($data['duration_minutes'] ?? 30)
        );

        return response()->json($slot);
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
