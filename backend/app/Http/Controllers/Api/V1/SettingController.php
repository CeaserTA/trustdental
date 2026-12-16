<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\AuditLog;
use App\Models\Setting;
use App\Services\WebsiteContent;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;

class SettingController extends Controller
{
    public function show(): JsonResponse
    {
        return response()->json([
            'data' => Setting::getAllAsClinicArray(),
        ]);
    }

    public function update(Request $request, WebsiteContent $website): JsonResponse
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
            'invoice_footer' => ['sometimes', 'nullable', 'string', 'max:1000'],
            'allow_receptionist_override' => ['sometimes', 'boolean'],
        ]);

        $before = Setting::getAllAsClinicArray();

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

        return response()->json(['data' => $after]);
    }
}
