<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\AuditLog;
use App\Models\Setting;
use App\Services\DentistAvailabilityService;
use App\Services\WebsiteContent;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;

class SettingController extends Controller
{
    public function show(DentistAvailabilityService $availability): JsonResponse
    {
        return response()->json([
            'data' => Setting::getAllAsClinicArray(),
            'lunch_affected_appointments' => $availability->affectedFutureAppointmentsForLunch(),
        ]);
    }

    public function update(Request $request, WebsiteContent $website, DentistAvailabilityService $availability): JsonResponse
    {
        Gate::authorize('update', Setting::class);

        $validated = $request->validate([
            'clinic_name' => ['sometimes', 'string', 'min:2', 'max:255'],
            'branch_name' => ['sometimes', 'string', 'max:255'],
            'address' => ['sometimes', 'string', 'max:500'],
            'phone' => ['sometimes', 'string', 'max:30'],
            'currency' => ['sometimes', 'string', 'max:10'],
            'working_hours' => ['sometimes', 'string', 'max:255'],
            'default_appointment_minutes' => ['sometimes', 'integer', 'min:15', 'max:180'],
            'discount_approval_limit' => ['sometimes', 'integer', 'min:0'],
            'invoice_due_days' => ['sometimes', 'integer', 'min:0', 'max:90'],
            'recall_months' => ['sometimes', 'integer', 'min:1', 'max:60'],
            'invoice_footer' => ['sometimes', 'nullable', 'string', 'max:1000'],
            'allow_receptionist_override' => ['sometimes', 'boolean'],
            'booking_past_grace_minutes' => ['sometimes', 'integer', 'min:0', 'max:60'],
            'walk_in_cutoff_minutes' => ['sometimes', 'integer', 'min:0', 'max:60'],
            'lunch_break_enabled' => ['sometimes', 'boolean'],
            'lunch_break_start' => ['sometimes', 'date_format:H:i'],
            'lunch_break_end' => ['sometimes', 'date_format:H:i'],
            'consultation_fee_required' => ['sometimes', 'boolean'],
            'consultation_service_id' => ['sometimes', 'nullable', 'integer', 'exists:services,id'],
            'patient_adult_age' => ['sometimes', 'integer', 'min:16', 'max:21'],
            'insurance_declaration_text' => ['sometimes', 'string', 'min:20', 'max:2000'],
        ]);

        $before = Setting::getAllAsClinicArray();

        // Validate lunch break ordering and bounds against clinic working hours
        $lunchEnabled = array_key_exists('lunch_break_enabled', $validated)
            ? (bool) $validated['lunch_break_enabled']
            : (bool) $before['lunch_break_enabled'];
        $lunchStart = $validated['lunch_break_start'] ?? $before['lunch_break_start'];
        $lunchEnd = $validated['lunch_break_end'] ?? $before['lunch_break_end'];

        if (array_intersect_key($validated, array_flip(['lunch_break_enabled', 'lunch_break_start', 'lunch_break_end']))) {
            if ($lunchEnd <= $lunchStart) {
                return response()->json([
                    'message' => 'Lunch break end time must be after start time.',
                    'errors' => [
                        'lunch_break_end' => ['Lunch break end time must be after start time.'],
                    ],
                ], 422);
            }

            if ($lunchEnabled) {
                $openDays = collect($website->settings()['hours']['weekly'] ?? [])
                    ->filter(fn ($d) => empty($d['closed']));
                if ($openDays->isNotEmpty()) {
                    $earliestOpen = $openDays->min(fn ($d) => substr((string) $d['opens'], 0, 5));
                    $latestClose = $openDays->max(fn ($d) => substr((string) $d['closes'], 0, 5));
                    if ($lunchStart < $earliestOpen || $lunchEnd > $latestClose) {
                        $msg = "Lunch break must be inside the clinic's working hours ({$earliestOpen}–{$latestClose}).";
                        return response()->json([
                            'message' => $msg,
                            'errors' => [
                                'lunch_break_start' => [$msg],
                            ],
                        ], 422);
                    }
                }
            }
        }

        // Increment insurance_declaration_version whenever insurance_declaration_text actually changes
        if (array_key_exists('insurance_declaration_text', $validated)) {
            $newText = trim((string) $validated['insurance_declaration_text']);
            $validated['insurance_declaration_text'] = $newText;
            $oldText = trim((string) ($before['insurance_declaration_text'] ?? ''));
            if ($newText !== $oldText) {
                $validated['insurance_declaration_version'] = ((int) ($before['insurance_declaration_version'] ?? 1)) + 1;
            }
        }

        foreach ($validated as $key => $value) {
            $stored = is_bool($value) ? ($value ? '1' : '0') : (string) ($value ?? '');
            Setting::updateOrCreate(
                ['key' => $key],
                ['value' => $stored]
            );
        }

        $after = Setting::getAllAsClinicArray();

        AuditLog::record(
            action: 'updated',
            auditableType: 'Setting',
            oldValues: $before,
            newValues: $after,
        );

        if (array_intersect_key($validated, WebsiteContent::CLINIC_FIELDS)) {
            $website->revalidate();
        }

        return response()->json([
            'data' => $after,
            'affected_appointments' => $availability->affectedFutureAppointmentsForLunch(),
        ]);
    }
}
