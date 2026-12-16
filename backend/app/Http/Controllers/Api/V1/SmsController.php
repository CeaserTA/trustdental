<?php

namespace App\Http\Controllers\Api\V1;

use App\Enums\Role;
use App\Http\Controllers\Controller;
use App\Models\Patient;
use App\Models\Setting;
use App\Models\SmsMessage;
use App\Models\SmsTemplate;
use App\Rules\UgandaPhone;
use App\Services\SmsService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class SmsController extends Controller
{
    public function __construct(private readonly SmsService $sms) {}

    public function templates(Request $request): JsonResponse
    {
        abort_unless(in_array($request->user()->role, [Role::Admin, Role::Receptionist], true), 403);

        return response()->json(['data' => SmsTemplate::orderBy('id')->get()]);
    }

    public function storeTemplate(Request $request): JsonResponse
    {
        abort_unless($request->user()->role === Role::Admin, 403);

        $data = $request->validate([
            'name' => ['required', 'string', 'max:150'],
            'event_type' => ['required', Rule::in(SmsTemplate::EVENT_TYPES)],
            'body' => ['required', 'string', 'max:640'],
            'is_active' => ['boolean'],
        ]);

        return response()->json(['data' => SmsTemplate::create($data)], 201);
    }

    public function updateTemplate(Request $request, SmsTemplate $template): JsonResponse
    {
        abort_unless($request->user()->role === Role::Admin, 403);

        $data = $request->validate([
            'name' => ['sometimes', 'required', 'string', 'max:150'],
            'event_type' => ['sometimes', 'required', Rule::in(SmsTemplate::EVENT_TYPES)],
            'body' => ['sometimes', 'required', 'string', 'max:640'],
            'is_active' => ['boolean'],
        ]);

        $template->update($data);

        return response()->json(['data' => $template->fresh()]);
    }

    public function messages(Request $request): JsonResponse
    {
        abort_unless(
            in_array($request->user()->role, [Role::Admin, Role::Receptionist, Role::Accountant], true),
            403
        );

        $query = SmsMessage::query()->with(['patient', 'createdBy'])->orderByDesc('created_at');

        if ($patientId = $request->query('patient_id')) {
            $query->where('patient_id', (int) $patientId);
        }
        if ($status = $request->query('status')) {
            $query->where('status', $status);
        }
        if ($eventType = $request->query('event_type')) {
            $query->where('event_type', $eventType);
        }
        if ($search = trim((string) $request->query('search', ''))) {
            $query->where(function ($q) use ($search) {
                $q->where('phone', 'like', "%{$search}%")
                    ->orWhere('body', 'like', "%{$search}%");
            });
        }

        $paginator = $query->paginate(min(max((int) $request->query('per_page', 25), 1), 100));

        $items = collect($paginator->items())->map(fn (SmsMessage $m) => $this->formatMessage($m))->all();

        return response()->json([
            'data' => $items,
            'meta' => [
                'current_page' => $paginator->currentPage(),
                'per_page' => $paginator->perPage(),
                'total' => $paginator->total(),
                'last_page' => $paginator->lastPage(),
            ],
        ]);
    }

    public function send(Request $request): JsonResponse
    {
        abort_unless(in_array($request->user()->role, [Role::Admin, Role::Receptionist], true), 403);

        $data = $request->validate([
            'patient_id' => ['nullable', 'integer', 'exists:patients,id'],
            'phone' => ['required', 'string', 'max:32', new UgandaPhone()],
            'body' => ['required', 'string', 'max:640'],
            'event_type' => ['nullable', Rule::in(SmsTemplate::EVENT_TYPES)],
        ]);

        $patient = isset($data['patient_id']) ? Patient::find($data['patient_id']) : null;

        $message = $this->sms->send(
            rawPhone: $data['phone'],
            body: $data['body'],
            eventType: $data['event_type'] ?? 'manual',
            patient: $patient,
            actor: $request->user(),
            respectQuietHours: false,
            throwOnOptOut: true
        );

        return response()->json([
            'data' => $this->formatMessage($message->load(['patient', 'createdBy'])),
        ], 201);
    }

    public function resend(Request $request, SmsMessage $message): JsonResponse
    {
        abort_unless(in_array($request->user()->role, [Role::Admin, Role::Receptionist], true), 403);

        $updated = $this->sms->resend($message, $request->user());

        return response()->json([
            'data' => $this->formatMessage($updated),
        ]);
    }

    public function getAutomations(Request $request): JsonResponse
    {
        abort_unless($request->user()->role === Role::Admin, 403);

        return response()->json(['data' => $this->readAutomations()]);
    }

    public function updateAutomations(Request $request): JsonResponse
    {
        abort_unless($request->user()->role === Role::Admin, 403);

        $data = $request->validate([
            'appointment_confirmation' => ['boolean'],
            'appointment_reminder' => ['boolean'],
            'payment_reminder' => ['boolean'],
            'post_treatment_follow_up' => ['boolean'],
            'reminder_hours_before' => ['integer', 'min:1', 'max:72'],
        ]);

        foreach ($data as $key => $val) {
            Setting::updateOrCreate(
                ['key' => "sms_auto_{$key}"],
                ['value' => is_bool($val) ? ($val ? '1' : '0') : (string) $val]
            );
        }

        return response()->json(['data' => $this->readAutomations()]);
    }

    public function togglePatientOptOut(Request $request, Patient $patient): JsonResponse
    {
        abort_unless(in_array($request->user()->role, [Role::Admin, Role::Receptionist], true), 403);

        $data = $request->validate([
            'sms_opt_out' => ['required', 'boolean'],
        ]);

        $patient->update(['sms_opt_out' => $data['sms_opt_out']]);

        return response()->json([
            'data' => [
                'patient_id' => $patient->id,
                'sms_opt_out' => (bool) $patient->sms_opt_out,
            ],
        ]);
    }

    private function readAutomations(): array
    {
        $raw = Setting::where('key', 'like', 'sms_auto_%')->pluck('value', 'key');

        return [
            'appointment_confirmation' => ($raw['sms_auto_appointment_confirmation'] ?? '1') === '1',
            'appointment_reminder' => ($raw['sms_auto_appointment_reminder'] ?? '1') === '1',
            'payment_reminder' => ($raw['sms_auto_payment_reminder'] ?? '0') === '1',
            'post_treatment_follow_up' => ($raw['sms_auto_post_treatment_follow_up'] ?? '1') === '1',
            'reminder_hours_before' => (int) ($raw['sms_auto_reminder_hours_before'] ?? 24),
        ];
    }

    private function formatMessage(SmsMessage $m): array
    {
        return [
            'id' => $m->id,
            'patient_id' => $m->patient_id,
            'patient_name' => $m->patient?->full_name,
            'phone' => $m->phone,
            'body' => $m->body,
            'event_type' => $m->event_type,
            'status' => $m->status,
            'error' => $m->error,
            'sent_at' => $m->sent_at?->toIso8601String(),
            'created_by_name' => $m->createdBy?->name ?? 'System',
        ];
    }
}
