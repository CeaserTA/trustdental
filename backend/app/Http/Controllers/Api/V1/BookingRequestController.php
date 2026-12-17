<?php

namespace App\Http\Controllers\Api\V1;

use App\Enums\Role;
use App\Models\Appointment;
use App\Models\AuditLog;
use App\Models\BookingRequest;
use App\Models\Patient;
use App\Models\User;
use App\Services\AppointmentService;
use App\Services\BookingAvailability;
use App\Services\DentistAvailabilityService;
use App\Services\SequenceService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class BookingRequestController
{
    private const RELATIONS = ['service', 'preferredDentist', 'insurer', 'patient', 'appointment'];

    public function index(Request $request): JsonResponse
    {
        $this->authorize($request);
        $filters = $request->validate([
            'status' => ['nullable', Rule::in(BookingRequest::STATUSES)],
            'date' => 'nullable|date_format:Y-m-d',
            'search' => 'nullable|string|max:120',
            'page' => 'nullable|integer|min:1',
            'per_page' => 'nullable|integer|between:1,100',
        ]);
        $query = BookingRequest::query()
            ->when($filters['date'] ?? null, fn ($q, $date) => $q->whereDate('preferred_starts_at', $date))
            ->when($filters['search'] ?? null, function ($q, $search) {
                $like = '%'.addcslashes($search, '\\%_').'%';
                $q->where(fn ($group) => $group->where('reference', 'like', $like)->orWhere('full_name', 'like', $like)
                    ->orWhere('phone', 'like', $like)->orWhereHas('service', fn ($s) => $s->where('name', 'like', $like)->orWhere('public_name', 'like', $like))
                    ->orWhereHas('patient', fn ($p) => $p->where('first_name', 'like', $like)->orWhere('last_name', 'like', $like)->orWhere('phone', 'like', $like)));
            });
        $counts = array_replace(array_fill_keys(BookingRequest::STATUSES, 0),
            (clone $query)->selectRaw('status, count(*) as total')->groupBy('status')->pluck('total', 'status')->map(fn ($n) => (int) $n)->all());
        $page = $query->when($filters['status'] ?? null, fn ($q, $status) => $q->where('status', $status))
            ->with(self::RELATIONS)->latest('created_at')->orderByDesc('id')->paginate($filters['per_page'] ?? 20);
        return response()->json([
            'data' => $page->getCollection()->map(fn ($booking) => $this->data($booking))->values(),
            'meta' => ['current_page' => $page->currentPage(), 'last_page' => $page->lastPage(), 'per_page' => $page->perPage(), 'total' => $page->total()],
            'counts' => $counts + ['all' => array_sum($counts)],
        ])->header('Cache-Control', 'no-store');
    }

    public function show(Request $request, BookingRequest $booking): JsonResponse
    {
        $this->authorize($request);
        return $this->detail($booking);
    }

    public function confirm(Request $request, BookingRequest $booking, AppointmentService $calendar, BookingAvailability $availability, DentistAvailabilityService $dentistAvailability, SequenceService $sequences): JsonResponse
    {
        $this->authorize($request);
        $input = $request->validate($this->timeRules() + [
            'patient_id' => ['required_without:new_patient', 'prohibits:new_patient', 'nullable', 'integer', Rule::exists('patients', 'id')->whereNull('deleted_at')],
            'new_patient' => 'required_without:patient_id|prohibits:patient_id|array:first_name,last_name,date_of_birth,gender',
            'new_patient.first_name' => 'required_with:new_patient|string|min:2|max:100',
            'new_patient.last_name' => 'required_with:new_patient|string|min:2|max:100',
            'new_patient.date_of_birth' => 'required_with:new_patient|date_format:Y-m-d|before_or_equal:today',
            'new_patient.gender' => 'required_with:new_patient|in:female,male,other',
            'override_shift' => ['sometimes', 'boolean'],
            'override_reason' => ['nullable', 'string', 'max:500'],
        ]);

        $result = DB::transaction(function () use ($booking, $request, $input, $calendar, $availability, $dentistAvailability, $sequences) {
            $row = $this->lockActionable($booking);
            $dentist = $this->dentist($input['dentist_id'], true);
            [$start, $end] = $this->calendarTime($input['starts_at'], $availability->duration());

            $clinicStart = DentistAvailabilityService::fromInput($input['starts_at']);
            $clinicEnd = $clinicStart->addMinutes($availability->duration());
            $check = $dentistAvailability->checkAvailability($dentist, $clinicStart, $clinicEnd, null, checkOverlap: false);

            $overrideReason = null;
            if (! $check['available']) {
                $canOverride = $dentistAvailability->isCodeOverridable($check['code'])
                    && $dentistAvailability->canUserOverride($request->user());
                $overrideRequested = (bool) ($input['override_shift'] ?? false);
                $message = $check['code'] === 'in_the_past'
                    ? 'The requested time has already passed. Please choose a new date and time.'
                    : $check['message'];
                if (! $overrideRequested || ! $canOverride) {
                    return response()->json([
                        'code' => $check['code'],
                        'message' => $message,
                        'errors' => ['starts_at' => [$message]],
                        'can_override' => $canOverride,
                    ], 422);
                }
                $cleanReason = trim((string) ($input['override_reason'] ?? ''));
                if ($cleanReason === '') {
                    return response()->json([
                        'code' => 'override_reason_required',
                        'message' => 'A reason is required to override a dentist\'s schedule.',
                        'errors' => ['override_reason' => ['A reason is required to override a dentist\'s schedule.']],
                        'can_override' => true,
                    ], 422);
                }
                $overrideReason = $cleanReason;
            }

            abort_if($calendar->findOverlap($dentist->id, $start, $end, lock: true), 409, 'The dentist already has an appointment at this time. Choose another time.');

            if (! empty($input['patient_id'])) {
                $patient = Patient::whereKey($input['patient_id'])->lockForUpdate()->first();
                abort_unless($patient, 422, 'Choose an existing patient.');
            } else {
                $patient = Patient::create($input['new_patient'] + [
                    'patient_number' => $sequences->next('patient', 'TD-', 6, 101),
                    'phone' => $row->phone,
                    'email' => $row->email,
                    'registered_by' => $request->user()->id,
                    'registration_source' => 'website',
                ]);
            }
            if ($row->insurance_provider_id && ! $patient->insurances()->where('insurance_provider_id', $row->insurance_provider_id)->exists()) {
                $patient->insurances()->create([
                    'insurance_provider_id' => $row->insurance_provider_id, 'member_number' => '',
                    'coverage_notes' => 'Reported on '.$row->reference.'. Verify coverage with the patient.',
                    'is_active' => true,
                ]);
            }
            if ($row->insurance_other) {
                $patient->update(['notes' => trim($patient->notes."\nInsurance reported on ".$row->reference.': '.$row->insurance_other)]);
            }
            $appointment = Appointment::create([
                'patient_id' => $patient->id, 'dentist_id' => $dentist->id, 'starts_at' => $start, 'ends_at' => $end,
                'status' => 'confirmed', 'reason' => $row->service->public_name ?? $row->service->name,
                'notes' => $row->reason, 'created_by' => $request->user()->id,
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
                        'booking_request_id' => $row->id,
                    ],
                );
            }

            return $this->transition($row, 'confirmed', $request->user()->id, [
                'patient_id' => $patient->id, 'appointment_id' => $appointment->id,
                'full_name' => null, 'phone' => null, 'email' => null, 'is_returning_patient' => null,
                'reason' => null, 'insurance_other' => null, 'ip_hash' => null, 'user_agent' => null,
            ]);
        }, 3);

        if ($result instanceof JsonResponse) {
            return $result;
        }

        return $this->detail($result);
    }

    public function propose(Request $request, BookingRequest $booking, BookingAvailability $availability, DentistAvailabilityService $dentistAvailability, AppointmentService $calendar): JsonResponse
    {
        $this->authorize($request);
        $data = $request->validate($this->timeRules() + ['message' => 'required|string|max:500']);
        $result = DB::transaction(function () use ($booking, $data, $request, $availability, $dentistAvailability, $calendar) {
            $row = $this->lockActionable($booking);
            $dentist = $this->dentist($data['dentist_id'], true);
            [$start, $end] = $this->calendarTime($data['starts_at'], $availability->duration());
            $clinicStart = DentistAvailabilityService::fromInput($data['starts_at']);
            $clinicEnd = $clinicStart->addMinutes($availability->duration());
            $check = $dentistAvailability->checkAvailability($dentist, $clinicStart, $clinicEnd, null, checkOverlap: false);
            if (! $check['available']) {
                return response()->json([
                    'code' => $check['code'],
                    'message' => $check['message'],
                    'errors' => ['starts_at' => [$check['message']]],
                ], 422);
            }
            abort_if($calendar->findOverlap($dentist->id, $start, $end, lock: true), 409, 'The dentist already has an appointment at this time. Choose another time.');
            return $this->detail($this->transition($row, 'alternative_proposed', $request->user()->id, [
                'proposed_starts_at' => $start, 'proposed_dentist_id' => $dentist->id, 'staff_note' => trim(strip_tags($data['message'])),
            ]));
        }, 3);

        return $result;
    }

    public function decline(Request $request, BookingRequest $booking): JsonResponse
    {
        $this->authorize($request);
        $data = $request->validate([
            'reason' => ['required', Rule::in(['No suitable time', 'Service unavailable', 'Duplicate request', 'Other'])],
            'note' => 'nullable|string|max:500',
        ]);
        return $this->mark($request, $booking, 'declined', [
            'decline_reason' => $data['reason'], 'staff_note' => trim(strip_tags($data['note'] ?? '')) ?: null,
        ]);
    }

    public function spam(Request $request, BookingRequest $booking): JsonResponse
    {
        $this->authorize($request);
        return $this->mark($request, $booking, 'spam');
    }

    private function mark(Request $request, BookingRequest $booking, string $status, array $extra = []): JsonResponse
    {
        $row = DB::transaction(fn () => $this->transition($this->lockActionable($booking), $status, $request->user()->id, $extra), 3);
        return $this->detail($row);
    }

    private function transition(BookingRequest $row, string $status, int $actor, array $extra): BookingRequest
    {
        $before = $row->only(['status', 'appointment_id', 'patient_id', 'proposed_dentist_id']);
        $row->update($extra + ['status' => $status, 'handled_by' => $actor, 'handled_at' => now()]);
        AuditLog::record('updated', 'BookingRequest', $row->id, $before,
            $row->only(['status', 'appointment_id', 'patient_id', 'proposed_dentist_id']));
        return $row;
    }

    private function lockActionable(BookingRequest $booking): BookingRequest
    {
        $row = BookingRequest::whereKey($booking->id)->lockForUpdate()->firstOrFail();
        abort_unless(in_array($row->status, BookingRequest::ACTIONABLE, true), 409, 'This request has already been handled.');
        return $row;
    }

    private function timeRules(): array
    {
        return ['dentist_id' => 'required|integer|min:1', 'starts_at' => 'required|date_format:Y-m-d\TH:i:sP'];
    }

    private function dentist(int $id, bool $lock): User
    {
        $dentist = User::whereKey($id)->where('role', Role::Dentist->value)->where('is_active', true)
            ->when($lock, fn ($query) => $query->lockForUpdate())->first();
        abort_unless($dentist, 422, 'Choose an active dentist.');
        return $dentist;
    }

    private function calendarTime(string $value, int $minutes): array
    {
        $start = AppointmentService::calendarInput($value);
        return [$start, $start->copy()->addMinutes($minutes)];
    }

    private function authorize(Request $request): void
    {
        abort_unless(
            $request->user()?->is_active && in_array($request->user()->role, [Role::Admin, Role::Receptionist], true),
            403
        );
    }

    private function detail(BookingRequest $row): JsonResponse
    {
        $row->load(self::RELATIONS);
        $matches = [];
        if ($row->phone) {
            $local = substr($row->phone, -9);
            $numbers = [$local, '0'.$local, '256'.$local];
            $matches = Patient::where(function ($query) use ($numbers) {
                $query->whereRaw("REGEXP_REPLACE(phone, '[^0-9]', '') IN (?, ?, ?)", $numbers)
                    ->orWhereRaw("REGEXP_REPLACE(alternative_phone, '[^0-9]', '') IN (?, ?, ?)", $numbers);
            })->orderBy('id')->limit(20)->get(['id', 'first_name', 'last_name', 'patient_number', 'phone'])
                ->map(fn (Patient $patient) => $patient->only(['id', 'full_name', 'patient_number', 'phone']))->all();
        }
        return response()->json(['data' => $this->data($row) + ['possible_patients' => $matches]])->header('Cache-Control', 'no-store');
    }

    private function data(BookingRequest $row): array
    {
        return [
            ...Arr::except($row->getAttributes(), ['ip_hash', 'user_agent', 'updated_at']),
            'full_name' => $row->full_name ?? $row->patient?->full_name ?? 'Archived request',
            'phone' => $row->phone ?? '',
            'preferred_starts_at' => AppointmentService::clinicIso($row->preferred_starts_at),
            'proposed_starts_at' => AppointmentService::clinicIso($row->proposed_starts_at),
            'consent_given_at' => $row->consent_given_at->toIso8601String(),
            'created_at' => $row->created_at->toIso8601String(),
            'handled_at' => $row->handled_at?->toIso8601String(),
            'service_name' => $row->service?->public_name ?? $row->service?->name ?? '',
            'preferred_dentist_name' => $row->preferredDentist?->name,
            'insurance_provider_name' => $row->insurer?->name,
            'confirmed_starts_at' => AppointmentService::clinicIso($row->appointment?->starts_at),
        ];
    }
}
