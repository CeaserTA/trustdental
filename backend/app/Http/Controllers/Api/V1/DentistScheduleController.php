<?php

namespace App\Http\Controllers\Api\V1;

use App\Enums\Role;
use App\Http\Controllers\Controller;
use App\Models\DentistShift;
use App\Models\DentistTimeOff;
use App\Models\RosterEntry;
use App\Models\User;
use App\Services\AppointmentService;
use App\Services\DentistAvailabilityService;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class DentistScheduleController extends Controller
{
    public function __construct(private readonly DentistAvailabilityService $availability) {}

    /**
     * List dentists with their schedule_mode and weekly shifts.
     * Dentist role sees only their own schedule. Accountant gets 403.
     */
    public function index(Request $request): JsonResponse
    {
        $user = $request->user();
        abort_unless(in_array($user->role, [Role::Admin, Role::Receptionist, Role::Dentist], true), 403);

        $query = User::query()
            ->where('role', Role::Dentist->value)
            ->where('is_active', true)
            ->with(['dentistShifts' => fn ($q) => $q->orderBy('weekday')->orderBy('start_time')])
            ->orderBy('name');

        if ($user->role === Role::Dentist) {
            $query->whereKey($user->id);
        }

        $dentists = $query->get()->map(fn (User $dentist) => [
            'id' => $dentist->id,
            'name' => $dentist->name,
            'schedule_mode' => $dentist->schedule_mode ?? 'weekly',
            'weekly_shifts' => $dentist->dentistShifts->map(fn (DentistShift $s) => [
                'id' => $s->id,
                'weekday' => $s->weekday,
                'start_time' => substr((string) $s->start_time, 0, 5),
                'end_time' => substr((string) $s->end_time, 0, 5),
            ])->values()->all(),
        ])->values();

        return response()->json(['data' => $dentists]);
    }

    /**
     * Update a dentist's weekly shifts (and optionally schedule_mode). Admin only.
     */
    public function updateWeekly(Request $request, User $dentist): JsonResponse
    {
        abort_unless($request->user()->role === Role::Admin, 403);
        abort_unless($dentist->role === Role::Dentist, 422, 'Selected user is not a dentist.');

        $validated = $request->validate([
            'schedule_mode' => ['sometimes', Rule::in(['weekly', 'roster'])],
            'shifts' => ['required', 'array'],
            'shifts.*.weekday' => ['required', 'integer', 'between:0,6'],
            'shifts.*.start_time' => ['required', 'date_format:H:i'],
            'shifts.*.end_time' => ['required', 'date_format:H:i'],
        ]);

        // Validate each shift end > start and no overlaps within the same weekday
        $byDay = [];
        foreach ($validated['shifts'] as $idx => $shift) {
            if ($shift['end_time'] <= $shift['start_time']) {
                return response()->json([
                    'message' => 'Shift end time must be after start time.',
                    'errors' => ["shifts.{$idx}.end_time" => ['End time must be after start time.']],
                ], 422);
            }
            $byDay[$shift['weekday']][] = $shift;
        }

        foreach ($byDay as $weekday => $dayShifts) {
            usort($dayShifts, fn ($a, $b) => strcmp($a['start_time'], $b['start_time']));
            for ($i = 1; $i < count($dayShifts); $i++) {
                if ($dayShifts[$i]['start_time'] < $dayShifts[$i - 1]['end_time']) {
                    return response()->json([
                        'message' => 'Shifts on the same day cannot overlap.',
                        'errors' => ['shifts' => ['Two shifts on the same day overlap.']],
                    ], 422);
                }
            }
        }

        DB::transaction(function () use ($dentist, $validated): void {
            if (isset($validated['schedule_mode'])) {
                $dentist->update(['schedule_mode' => $validated['schedule_mode']]);
            }

            $dentist->dentistShifts()->delete();

            foreach ($validated['shifts'] as $shift) {
                DentistShift::create([
                    'user_id' => $dentist->id,
                    'weekday' => (int) $shift['weekday'],
                    'start_time' => $shift['start_time'],
                    'end_time' => $shift['end_time'],
                ]);
            }
        });

        $dentist->refresh()->load(['dentistShifts' => fn ($q) => $q->orderBy('weekday')->orderBy('start_time')]);
        $affected = $this->availability->affectedFutureAppointments($dentist->id);

        return response()->json([
            'data' => [
                'id' => $dentist->id,
                'name' => $dentist->name,
                'schedule_mode' => $dentist->schedule_mode,
                'weekly_shifts' => $dentist->dentistShifts->map(fn (DentistShift $s) => [
                    'id' => $s->id,
                    'weekday' => $s->weekday,
                    'start_time' => substr((string) $s->start_time, 0, 5),
                    'end_time' => substr((string) $s->end_time, 0, 5),
                ])->values()->all(),
            ],
            'affected_appointments' => $affected,
        ]);
    }

    /**
     * Switch a dentist between 'weekly' and 'roster' mode. Admin only.
     */
    public function updateMode(Request $request, User $dentist): JsonResponse
    {
        abort_unless($request->user()->role === Role::Admin, 403);
        abort_unless($dentist->role === Role::Dentist, 422, 'Selected user is not a dentist.');

        $validated = $request->validate([
            'schedule_mode' => ['required', Rule::in(['weekly', 'roster'])],
        ]);

        $dentist->update(['schedule_mode' => $validated['schedule_mode']]);
        $affected = $this->availability->affectedFutureAppointments($dentist->id);

        return response()->json([
            'data' => [
                'id' => $dentist->id,
                'name' => $dentist->name,
                'schedule_mode' => $dentist->schedule_mode,
            ],
            'affected_appointments' => $affected,
        ]);
    }

    /**
     * Fetch roster entries for a date range [from, to].
     * Dentist role sees only their own rows. Accountant gets 403.
     */
    public function roster(Request $request): JsonResponse
    {
        $user = $request->user();
        abort_unless(in_array($user->role, [Role::Admin, Role::Receptionist, Role::Dentist], true), 403);

        $validated = $request->validate([
            'from' => ['required', 'date_format:Y-m-d'],
            'to' => ['required', 'date_format:Y-m-d', 'after_or_equal:from'],
        ]);

        $query = RosterEntry::query()
            ->with('shiftTemplate')
            ->whereDate('date', '>=', $validated['from'])
            ->whereDate('date', '<=', $validated['to'])
            ->orderBy('date');

        if ($user->role === Role::Dentist) {
            $query->where('user_id', $user->id);
        }

        $entries = $query->get()->map(fn (RosterEntry $e) => $this->serializeRoster($e))->values();

        return response()->json(['data' => $entries]);
    }

    /**
     * Upsert or clear a single roster cell. Admin & Receptionist only.
     */
    public function upsertRoster(Request $request): JsonResponse
    {
        abort_unless(in_array($request->user()->role, [Role::Admin, Role::Receptionist], true), 403);

        $validated = $request->validate([
            'user_id' => ['required', 'integer', 'exists:users,id'],
            'date' => ['required', 'date_format:Y-m-d'],
            'mode' => ['required', Rule::in(['off', 'template', 'full_day', 'custom'])],
            'shift_template_id' => ['required_if:mode,template', 'nullable', 'integer', 'exists:shift_templates,id'],
            'custom_start_time' => ['required_if:mode,custom', 'nullable', 'date_format:H:i'],
            'custom_end_time' => ['required_if:mode,custom', 'nullable', 'date_format:H:i', 'after:custom_start_time'],
        ]);

        $dentist = User::whereKey($validated['user_id'])->where('role', Role::Dentist->value)->firstOrFail();

        if ($validated['mode'] === 'off') {
            RosterEntry::query()
                ->where('user_id', $dentist->id)
                ->whereDate('date', $validated['date'])
                ->delete();

            $entry = null;
        } else {
            $existing = RosterEntry::query()
                ->where('user_id', $dentist->id)
                ->whereDate('date', $validated['date'])
                ->first();

            $attributes = [
                'user_id' => $dentist->id,
                'date' => $validated['date'],
                'shift_template_id' => $validated['mode'] === 'template' ? $validated['shift_template_id'] : null,
                'is_full_day' => $validated['mode'] === 'full_day',
                'custom_start_time' => $validated['mode'] === 'custom' ? $validated['custom_start_time'] : null,
                'custom_end_time' => $validated['mode'] === 'custom' ? $validated['custom_end_time'] : null,
            ];

            if ($existing) {
                $existing->update($attributes);
                $entry = $existing->fresh('shiftTemplate');
            } else {
                $entry = RosterEntry::create($attributes)->load('shiftTemplate');
            }
        }

        $affected = $this->availability->affectedFutureAppointments($dentist->id, $validated['date'], $validated['date']);

        return response()->json([
            'data' => $entry ? $this->serializeRoster($entry) : null,
            'affected_appointments' => $affected,
        ]);
    }

    /**
     * Copy previous week's roster entries into the target week (7 days starting at week_start).
     * Admin & Receptionist only.
     */
    public function copyPreviousWeek(Request $request): JsonResponse
    {
        abort_unless(in_array($request->user()->role, [Role::Admin, Role::Receptionist], true), 403);

        $validated = $request->validate([
            'week_start' => ['required', 'date_format:Y-m-d'],
        ]);

        $targetStart = CarbonImmutable::parse($validated['week_start'], DentistAvailabilityService::ZONE);
        $targetEnd = $targetStart->addDays(6);
        $sourceStart = $targetStart->subDays(7);
        $sourceEnd = $targetStart->subDay();

        $rosterDentistIds = User::query()
            ->where('role', Role::Dentist->value)
            ->where('is_active', true)
            ->where('schedule_mode', 'roster')
            ->pluck('id');

        $sourceEntries = RosterEntry::query()
            ->whereIn('user_id', $rosterDentistIds)
            ->whereDate('date', '>=', $sourceStart->toDateString())
            ->whereDate('date', '<=', $sourceEnd->toDateString())
            ->get();

        DB::transaction(function () use ($rosterDentistIds, $targetStart, $targetEnd, $sourceEntries): void {
            RosterEntry::query()
                ->whereIn('user_id', $rosterDentistIds)
                ->whereDate('date', '>=', $targetStart->toDateString())
                ->whereDate('date', '<=', $targetEnd->toDateString())
                ->delete();

            foreach ($sourceEntries as $src) {
                $newDate = CarbonImmutable::parse($src->date->toDateString(), DentistAvailabilityService::ZONE)
                    ->addDays(7)
                    ->toDateString();

                RosterEntry::create([
                    'user_id' => $src->user_id,
                    'date' => $newDate,
                    'shift_template_id' => $src->shift_template_id,
                    'is_full_day' => $src->is_full_day,
                    'custom_start_time' => $src->custom_start_time,
                    'custom_end_time' => $src->custom_end_time,
                ]);
            }
        });

        $affected = [];
        foreach ($rosterDentistIds as $dentistId) {
            $affected = array_merge(
                $affected,
                $this->availability->affectedFutureAppointments($dentistId, $targetStart->toDateString(), $targetEnd->toDateString())
            );
        }

        $copied = RosterEntry::query()
            ->with('shiftTemplate')
            ->whereIn('user_id', $rosterDentistIds)
            ->whereDate('date', '>=', $targetStart->toDateString())
            ->whereDate('date', '<=', $targetEnd->toDateString())
            ->orderBy('date')
            ->get()
            ->map(fn (RosterEntry $e) => $this->serializeRoster($e))
            ->values();

        return response()->json([
            'data' => $copied,
            'affected_appointments' => $affected,
        ]);
    }

    /**
     * List time-off entries. Dentist role sees only their own. Accountant gets 403.
     */
    public function listTimeOff(Request $request): JsonResponse
    {
        $user = $request->user();
        abort_unless(in_array($user->role, [Role::Admin, Role::Receptionist, Role::Dentist], true), 403);

        $query = DentistTimeOff::query()
            ->with(['dentist', 'createdBy'])
            ->orderByDesc('starts_at');

        if ($user->role === Role::Dentist) {
            $query->where('user_id', $user->id);
        } elseif ($dentistId = $request->query('dentist_id')) {
            $query->where('user_id', (int) $dentistId);
        }

        if ($from = $request->query('from')) {
            $query->where('ends_at', '>=', "{$from} 00:00:00");
        }
        if ($to = $request->query('to')) {
            $query->where('starts_at', '<=', "{$to} 23:59:59");
        }

        $items = $query->get()->map(fn (DentistTimeOff $off) => $this->serializeTimeOff($off))->values();

        return response()->json(['data' => $items]);
    }

    /**
     * Create a time-off entry. Admin & Receptionist only.
     * Returns affected_appointments without auto-cancelling them.
     */
    public function storeTimeOff(Request $request): JsonResponse
    {
        abort_unless(in_array($request->user()->role, [Role::Admin, Role::Receptionist], true), 403);

        $validated = $request->validate([
            'user_id' => ['required', 'integer', 'exists:users,id'],
            'starts_at' => ['required', 'date'],
            'ends_at' => ['required', 'date', 'after:starts_at'],
            'type' => ['required', Rule::in(DentistTimeOff::TYPES)],
            'note' => ['nullable', 'string', 'max:500'],
        ]);

        $dentist = User::whereKey($validated['user_id'])->where('role', Role::Dentist->value)->firstOrFail();
        $startsAt = AppointmentService::calendarInput($validated['starts_at']);
        $endsAt = AppointmentService::calendarInput($validated['ends_at']);

        $timeOff = DentistTimeOff::create([
            'user_id' => $dentist->id,
            'starts_at' => $startsAt,
            'ends_at' => $endsAt,
            'type' => $validated['type'],
            'note' => isset($validated['note']) ? trim($validated['note']) ?: null : null,
            'created_by' => $request->user()->id,
        ])->load(['dentist', 'createdBy']);

        $affected = $this->availability->affectedFutureAppointments(
            $dentist->id,
            $startsAt->toDateString(),
            $endsAt->toDateString()
        );

        return response()->json([
            'data' => $this->serializeTimeOff($timeOff),
            'affected_appointments' => $affected,
        ], 201);
    }

    /**
     * Update an existing time-off entry. Admin & Receptionist only.
     * Returns affected_appointments without auto-cancelling them.
     */
    public function updateTimeOff(Request $request, DentistTimeOff $timeOff): JsonResponse
    {
        abort_unless(in_array($request->user()->role, [Role::Admin, Role::Receptionist], true), 403);

        $validated = $request->validate([
            'user_id' => ['required', 'integer', 'exists:users,id'],
            'starts_at' => ['required', 'date'],
            'ends_at' => ['required', 'date', 'after:starts_at'],
            'type' => ['required', Rule::in(DentistTimeOff::TYPES)],
            'note' => ['nullable', 'string', 'max:500'],
        ]);

        $dentist = User::whereKey($validated['user_id'])->where('role', Role::Dentist->value)->firstOrFail();
        $startsAt = AppointmentService::calendarInput($validated['starts_at']);
        $endsAt = AppointmentService::calendarInput($validated['ends_at']);

        $timeOff->update([
            'user_id' => $dentist->id,
            'starts_at' => $startsAt,
            'ends_at' => $endsAt,
            'type' => $validated['type'],
            'note' => isset($validated['note']) ? trim($validated['note']) ?: null : null,
        ]);

        $timeOff->refresh()->load(['dentist', 'createdBy']);

        $affected = $this->availability->affectedFutureAppointments(
            $dentist->id,
            $startsAt->toDateString(),
            $endsAt->toDateString()
        );

        return response()->json([
            'data' => $this->serializeTimeOff($timeOff),
            'affected_appointments' => $affected,
        ]);
    }

    /**
     * Delete a time-off entry. Admin & Receptionist only.
     */
    public function destroyTimeOff(Request $request, DentistTimeOff $timeOff): JsonResponse
    {
        abort_unless(in_array($request->user()->role, [Role::Admin, Role::Receptionist], true), 403);

        $timeOff->delete();

        return response()->json(['message' => 'Time off removed.']);
    }

    /**
     * Inline availability pre-check for the booking/reschedule form.
     */
    public function checkAvailability(Request $request): JsonResponse
    {
        $user = $request->user();
        abort_unless(in_array($user->role, [Role::Admin, Role::Receptionist, Role::Dentist], true), 403);

        $validated = $request->validate([
            'dentist_id' => ['required', 'integer', 'exists:users,id'],
            'starts_at' => ['required', 'date'],
            'ends_at' => ['required', 'date', 'after:starts_at'],
            'exclude_appointment_id' => ['nullable', 'integer'],
        ]);

        $dentist = User::whereKey($validated['dentist_id'])->where('role', Role::Dentist->value)->firstOrFail();
        $start = DentistAvailabilityService::fromInput($validated['starts_at']);
        $end = DentistAvailabilityService::fromInput($validated['ends_at']);

        $result = $this->availability->checkAvailability(
            $dentist,
            $start,
            $end,
            isset($validated['exclude_appointment_id']) ? (int) $validated['exclude_appointment_id'] : null,
            checkOverlap: true
        );

        return response()->json([
            'available' => $result['available'],
            'code' => $result['code'],
            'message' => $result['message'],
            'shifts' => $result['shifts'],
            'can_override' => $this->availability->isCodeOverridable($result['code'])
                && $this->availability->canUserOverride($user),
            'clinic_now' => $this->availability->clinicNow()->toIso8601String(),
        ]);
    }

    /**
     * Dentists on duty for a given [starts_at, ends_at] interval (booking form dropdown).
     */
    public function onDuty(Request $request): JsonResponse
    {
        $user = $request->user();
        abort_unless(in_array($user->role, [Role::Admin, Role::Receptionist, Role::Dentist], true), 403);

        $validated = $request->validate([
            'starts_at' => ['required', 'date'],
            'ends_at' => ['required', 'date', 'after:starts_at'],
            'exclude_appointment_id' => ['nullable', 'integer'],
            'include_busy' => ['nullable', 'boolean'],
        ]);

        $start = DentistAvailabilityService::fromInput($validated['starts_at']);
        $end = DentistAvailabilityService::fromInput($validated['ends_at']);

        $dentists = $this->availability->dentistsOnDutyAt(
            $start,
            $end,
            isset($validated['exclude_appointment_id']) ? (int) $validated['exclude_appointment_id'] : null,
            includeBusy: filter_var($validated['include_busy'] ?? true, FILTER_VALIDATE_BOOLEAN)
        );

        return response()->json(['data' => $dentists]);
    }

    /**
     * Calendar week view shading payload (working hours + time off per dentist per day).
     */
    public function calendarOverlay(Request $request): JsonResponse
    {
        $user = $request->user();
        abort_unless(in_array($user->role, [Role::Admin, Role::Receptionist, Role::Dentist], true), 403);

        $validated = $request->validate([
            'from' => ['required', 'date_format:Y-m-d'],
            'to' => ['required', 'date_format:Y-m-d', 'after_or_equal:from'],
            'dentist_id' => ['nullable', 'integer'],
        ]);

        $dentistId = $user->role === Role::Dentist
            ? $user->id
            : (isset($validated['dentist_id']) ? (int) $validated['dentist_id'] : null);

        return response()->json([
            'data' => $this->availability->calendarScheduleForRange(
                $validated['from'],
                $validated['to'],
                $dentistId
            ),
        ]);
    }

    /**
     * Dentists on duty today summary (Admin & Receptionist dashboards).
     */
    public function onDutyToday(Request $request): JsonResponse
    {
        abort_unless(in_array($request->user()->role, [Role::Admin, Role::Receptionist], true), 403);

        return response()->json([
            'data' => $this->availability->dentistsOnDutyToday(),
        ]);
    }

    private function serializeRoster(RosterEntry $e): array
    {
        $mode = 'off';
        if ($e->is_full_day) {
            $mode = 'full_day';
        } elseif ($e->shift_template_id) {
            $mode = 'template';
        } elseif ($e->custom_start_time && $e->custom_end_time) {
            $mode = 'custom';
        }

        return [
            'id' => $e->id,
            'user_id' => $e->user_id,
            'date' => $e->date->toDateString(),
            'mode' => $mode,
            'shift_template_id' => $e->shift_template_id,
            'shift_template_name' => $e->shiftTemplate?->name,
            'is_full_day' => (bool) $e->is_full_day,
            'custom_start_time' => $e->custom_start_time ? substr((string) $e->custom_start_time, 0, 5) : null,
            'custom_end_time' => $e->custom_end_time ? substr((string) $e->custom_end_time, 0, 5) : null,
        ];
    }

    private function serializeTimeOff(DentistTimeOff $off): array
    {
        return [
            'id' => $off->id,
            'user_id' => $off->user_id,
            'dentist_name' => $off->dentist?->name ?? '',
            'starts_at' => AppointmentService::clinicIso($off->starts_at),
            'ends_at' => AppointmentService::clinicIso($off->ends_at),
            'type' => $off->type,
            'note' => $off->note,
            'created_by' => $off->created_by,
            'created_by_name' => $off->createdBy?->name ?? '',
        ];
    }
}
