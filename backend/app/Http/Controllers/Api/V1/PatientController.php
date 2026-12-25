<?php

namespace App\Http\Controllers\Api\V1;

use App\Enums\Role;
use App\Http\Controllers\Controller;
use App\Http\Resources\DentalHistoryResource;
use App\Http\Resources\EmergencyContactResource;
use App\Http\Resources\MedicalHistoryResource;
use App\Http\Resources\PatientDetailResource;
use App\Http\Resources\PatientResource;
use App\Models\EmergencyContact;
use App\Models\Patient;
use App\Rules\UgandaPhone;
use App\Services\PatientInsightsService;
use App\Services\PatientSummaryService;
use App\Services\SequenceService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class PatientController extends Controller
{
    public function __construct(
        private readonly SequenceService $sequences,
        private readonly PatientSummaryService $summary,
        private readonly PatientInsightsService $insights,
    ) {}

    public function summary(Request $request): JsonResponse
    {
        $this->authorize('viewAny', Patient::class);

        return response()->json([
            'data' => $this->summary->summaryForRole($request->user()->role),
        ]);
    }

    public function insights(Request $request): JsonResponse
    {
        $this->authorize('viewAny', Patient::class);
        abort_if($request->user()->role === Role::Accountant, 403);

        $validated = $request->validate([
            'range' => ['sometimes', 'string', Rule::in(PatientInsightsService::RANGES)],
            'granularity' => ['sometimes', 'nullable', 'string', Rule::in(PatientInsightsService::GRANULARITIES)],
        ]);

        $range = $validated['range'] ?? '12m';
        $granularity = $validated['granularity'] ?? null;

        return response()->json([
            'data' => $this->insights->insightsForRole($request->user()->role, $range, $granularity),
        ]);
    }

    public function dataQuality(Request $request): JsonResponse
    {
        abort_unless($request->user()->role === Role::Admin, 403);

        return response()->json([
            'data' => $this->summary->dataQualityReport(),
        ]);
    }

    public function index(Request $request): JsonResponse
    {
        $this->authorize('viewAny', Patient::class);

        $role = $request->user()->role;
        $query = Patient::query()->with(['medicalHistory', 'insurances.provider']);

        if ($role !== Role::Accountant) {
            $query->addSelect([
                'last_visit_at' => \App\Models\Visit::selectRaw('MAX(visited_at)')
                    ->whereColumn('visits.patient_id', 'patients.id')
                    ->whereNull('visits.deleted_at'),
            ]);
        }

        if ($search = trim((string) $request->query('search', ''))) {
            $compactDigits = preg_replace('/\D+/', '', $search) ?? '';
            $ugPhoneDigits = null;
            if (strlen($compactDigits) >= 4) {
                $ugPhoneDigits = str_starts_with($compactDigits, '0')
                    ? '256' . substr($compactDigits, 1)
                    : $compactDigits;
            }
            $tokens = preg_split('/\s+/', $search, -1, PREG_SPLIT_NO_EMPTY) ?: [];

            $query->where(function ($q) use ($search, $compactDigits, $ugPhoneDigits, $tokens) {
                $q->where('first_name', 'like', "%{$search}%")
                    ->orWhere('last_name', 'like', "%{$search}%")
                    ->orWhereRaw("CONCAT(first_name, ' ', last_name) LIKE ?", ["%{$search}%"])
                    ->orWhereRaw("CONCAT(last_name, ' ', first_name) LIKE ?", ["%{$search}%"])
                    ->orWhere('phone', 'like', "%{$search}%")
                    ->orWhere('patient_number', 'like', "%{$search}%")
                    ->orWhereRaw("REPLACE(patient_number, '-', '') LIKE ?", ['%' . str_replace('-', '', $search) . '%']);

                if ($compactDigits !== '' && strlen($compactDigits) >= 4) {
                    $q->orWhereRaw(
                        "REPLACE(REPLACE(REPLACE(phone, ' ', ''), '-', ''), '+', '') LIKE ?",
                        ["%{$compactDigits}%"]
                    );
                    if ($ugPhoneDigits !== null && $ugPhoneDigits !== $compactDigits) {
                        $q->orWhereRaw(
                            "REPLACE(REPLACE(REPLACE(phone, ' ', ''), '-', ''), '+', '') LIKE ?",
                            ["%{$ugPhoneDigits}%"]
                        );
                    }
                }

                if (count($tokens) > 1) {
                    $q->orWhere(function ($tokenGroup) use ($tokens) {
                        foreach ($tokens as $token) {
                            $tokenGroup->where(function ($sub) use ($token) {
                                $sub->where('first_name', 'like', "%{$token}%")
                                    ->orWhere('last_name', 'like', "%{$token}%")
                                    ->orWhere('phone', 'like', "%{$token}%")
                                    ->orWhere('patient_number', 'like', "%{$token}%");
                            });
                        }
                    });
                }
            });
        }

        $this->summary->applyListFilters($query, $role, [
            'balance' => $request->query('balance'),
            'registered' => $request->query('registered'),
            'recall' => $request->query('recall'),
            'upcoming' => $request->query('upcoming'),
            'insurance' => $request->query('insurance'),
            'last_visit' => $request->query('last_visit'),
        ]);

        $this->insights->applyInsightsFilters($query, $role, [
            'registered_from' => $request->query('registered_from'),
            'registered_to' => $request->query('registered_to'),
            'registration_source' => $request->query('registration_source'),
            'age_group' => $request->query('age_group'),
            'gender' => $request->query('gender'),
        ]);

        $sort = (string) $request->query('sort', '-created_at');
        $direction = str_starts_with($sort, '-') ? 'desc' : 'asc';
        $column = ltrim($sort, '-');
        if ($column === 'name') {
            $query->orderBy('last_name', $direction)->orderBy('first_name', $direction);
        } elseif ($column === 'last_visit_at' && $role !== Role::Accountant) {
            $query->orderBy('last_visit_at', $direction);
        } elseif (in_array($column, ['created_at', 'first_name', 'last_name', 'patient_number'], true)) {
            $query->orderBy($column, $direction);
        } else {
            $query->orderByDesc('created_at');
        }

        $perPage = min(max((int) $request->query('per_page', 15), 1), 100);
        $paginator = $query->paginate($perPage);

        return response()->json([
            'data' => PatientResource::collection($paginator->items())->resolve($request),
            'meta' => [
                'current_page' => $paginator->currentPage(),
                'per_page' => $paginator->perPage(),
                'total' => $paginator->total(),
                'last_page' => $paginator->lastPage(),
            ],
        ]);
    }

    public function checkDuplicate(Request $request): JsonResponse
    {
        $this->authorize('create', Patient::class);

        $data = $request->validate([
            'first_name' => ['nullable', 'string', 'max:100'],
            'last_name' => ['nullable', 'string', 'max:100'],
            'phone' => ['nullable', 'string', 'max:32'],
        ]);

        $phoneDigits = preg_replace('/\D+/', '', (string) ($data['phone'] ?? ''));
        $first = trim((string) ($data['first_name'] ?? ''));
        $last = trim((string) ($data['last_name'] ?? ''));

        $matches = [];
        if ($phoneDigits !== '' || ($first !== '' && $last !== '')) {
            $candidates = Patient::query()
                ->where(function ($q) use ($phoneDigits, $first, $last) {
                    if (strlen($phoneDigits) >= 6) {
                        $suffix = substr($phoneDigits, -9);
                        $q->orWhereRaw("REPLACE(REPLACE(REPLACE(phone, ' ', ''), '+', ''), '-', '') LIKE ?", ["%{$suffix}"]);
                    }
                    if ($first !== '' && $last !== '') {
                        $q->orWhere(function ($nameQ) use ($first, $last) {
                            $nameQ->whereRaw('LOWER(first_name) = ?', [strtolower($first)])
                                ->whereRaw('LOWER(last_name) = ?', [strtolower($last)]);
                        });
                    }
                })
                ->limit(10)
                ->get();

            foreach ($candidates as $p) {
                $pDigits = preg_replace('/\D+/', '', $p->phone);
                $phoneMatch = strlen($phoneDigits) >= 6 && str_ends_with($pDigits, substr($phoneDigits, -9));
                $exactNameMatch = $first !== '' && $last !== ''
                    && strtolower($p->first_name) === strtolower($first)
                    && strtolower($p->last_name) === strtolower($last);
                $similarNameMatch = PatientSummaryService::namesAreSimilar($p->first_name, $p->last_name, $first, $last);

                if ($phoneMatch && $exactNameMatch) {
                    $reason = 'Matching name and phone number';
                } elseif ($phoneMatch && $similarNameMatch) {
                    $reason = 'Same phone number and similar name';
                } elseif ($phoneMatch) {
                    $reason = 'Matching phone number';
                } else {
                    $reason = 'Matching full name';
                }

                $matches[] = [
                    'id' => $p->id,
                    'patient_number' => $p->patient_number,
                    'full_name' => $p->full_name,
                    'phone' => $p->phone,
                    'date_of_birth' => $p->date_of_birth?->format('Y-m-d'),
                    'reason' => $reason,
                ];
            }
        }

        return response()->json(['matches' => $matches]);
    }

    public function store(Request $request): JsonResponse
    {
        $this->authorize('create', Patient::class);

        $data = $request->validate([
            'first_name' => ['required', 'string', 'max:100'],
            'last_name' => ['required', 'string', 'max:100'],
            'date_of_birth' => ['required', 'date', 'before_or_equal:today'],
            'gender' => ['required', Rule::in(['male', 'female', 'other'])],
            'phone' => ['required', 'string', 'max:32', new UgandaPhone()],
            'alternative_phone' => ['nullable', 'string', 'max:32', new UgandaPhone()],
            'email' => ['nullable', 'email', 'max:150'],
            'address' => ['nullable', 'string', 'max:255'],
            'district' => ['nullable', 'string', 'max:120'],
            'occupation' => ['nullable', 'string', 'max:120'],
            'national_id' => ['nullable', 'string', 'max:64'],
            'notes' => ['nullable', 'string'],
            'registration_source' => ['sometimes', 'nullable', Rule::in(Patient::REGISTRATION_SOURCES)],
        ]);

        $data['phone'] = UgandaPhone::normalize($data['phone']);
        if (! empty($data['alternative_phone'])) {
            $data['alternative_phone'] = UgandaPhone::normalize($data['alternative_phone']);
        }
        $data['registration_source'] = $data['registration_source'] ?? 'walk_in';

        $patient = Patient::create([
            ...$data,
            'patient_number' => $this->sequences->next('patient', 'TD-', 6, 101),
            'registered_by' => $request->user()->id,
        ]);

        PatientSummaryService::clearCache();

        return response()->json([
            'data' => new PatientResource($patient->load('medicalHistory')),
        ], 201);
    }

    public function show(Patient $patient): JsonResponse
    {
        $this->authorize('view', $patient);

        $patient->load(['emergencyContacts', 'medicalHistory.updatedBy', 'dentalHistory', 'insurances.provider']);

        return response()->json([
            'data' => new PatientDetailResource($patient),
        ]);
    }

    public function update(Request $request, Patient $patient): JsonResponse
    {
        $this->authorize('update', $patient);

        $data = $request->validate([
            'first_name' => ['sometimes', 'required', 'string', 'max:100'],
            'last_name' => ['sometimes', 'required', 'string', 'max:100'],
            'date_of_birth' => ['sometimes', 'required', 'date', 'before_or_equal:today'],
            'gender' => ['sometimes', 'required', Rule::in(['male', 'female', 'other'])],
            'phone' => ['sometimes', 'required', 'string', 'max:32', new UgandaPhone()],
            'alternative_phone' => ['nullable', 'string', 'max:32', new UgandaPhone()],
            'email' => ['nullable', 'email', 'max:150'],
            'address' => ['nullable', 'string', 'max:255'],
            'district' => ['nullable', 'string', 'max:120'],
            'occupation' => ['nullable', 'string', 'max:120'],
            'national_id' => ['nullable', 'string', 'max:64'],
            'notes' => ['nullable', 'string'],
            'registration_source' => ['sometimes', 'nullable', Rule::in(Patient::REGISTRATION_SOURCES)],
        ]);

        if (isset($data['phone'])) {
            $data['phone'] = UgandaPhone::normalize($data['phone']);
        }
        if (array_key_exists('alternative_phone', $data) && ! empty($data['alternative_phone'])) {
            $data['alternative_phone'] = UgandaPhone::normalize($data['alternative_phone']);
        }

        $patient->update($data);
        PatientSummaryService::clearCache();

        return response()->json([
            'data' => new PatientResource($patient->fresh()->load('medicalHistory')),
        ]);
    }

    public function destroy(Patient $patient): JsonResponse
    {
        $this->authorize('delete', $patient);

        $patient->delete();
        PatientSummaryService::clearCache();

        return response()->json(null, 204);
    }

    public function emergencyContacts(Patient $patient): JsonResponse
    {
        $this->authorize('manageEmergencyContacts', $patient);

        return response()->json([
            'data' => EmergencyContactResource::collection($patient->emergencyContacts),
        ]);
    }

    public function storeEmergencyContact(Request $request, Patient $patient): JsonResponse
    {
        $this->authorize('manageEmergencyContacts', $patient);

        $data = $request->validate([
            'name' => ['required', 'string', 'max:120'],
            'relationship' => ['required', 'string', 'max:80'],
            'phone' => ['required', 'string', 'max:32', new UgandaPhone()],
        ]);

        $contact = $patient->emergencyContacts()->create($data);

        return response()->json([
            'data' => new EmergencyContactResource($contact),
        ], 201);
    }

    public function updateEmergencyContact(Request $request, Patient $patient, EmergencyContact $contact): JsonResponse
    {
        $this->authorize('manageEmergencyContacts', $patient);
        abort_if($contact->patient_id !== $patient->id, 404);

        $data = $request->validate([
            'name' => ['required', 'string', 'max:120'],
            'relationship' => ['required', 'string', 'max:80'],
            'phone' => ['required', 'string', 'max:32', new UgandaPhone()],
        ]);

        $contact->update($data);

        return response()->json([
            'data' => new EmergencyContactResource($contact),
        ]);
    }

    public function destroyEmergencyContact(Patient $patient, EmergencyContact $contact): JsonResponse
    {
        $this->authorize('manageEmergencyContacts', $patient);
        abort_if($contact->patient_id !== $patient->id, 404);

        $contact->delete();

        return response()->json(null, 204);
    }

    public function showMedicalHistory(Patient $patient): JsonResponse
    {
        $this->authorize('viewClinical', $patient);

        $history = $patient->medicalHistory?->load('updatedBy');

        return response()->json([
            'data' => $history ? new MedicalHistoryResource($history) : null,
        ]);
    }

    public function upsertMedicalHistory(Request $request, Patient $patient): JsonResponse
    {
        $this->authorize('updateClinical', $patient);

        $data = $request->validate([
            'allergies' => ['nullable', 'string'],
            'current_medications' => ['nullable', 'string'],
            'chronic_conditions' => ['nullable', 'string'],
            'previous_surgeries' => ['nullable', 'string'],
            'is_pregnant' => ['boolean'],
            'smoker' => ['boolean'],
            'other_notes' => ['nullable', 'string'],
        ]);

        $history = $patient->medicalHistory()->updateOrCreate(
            ['patient_id' => $patient->id],
            [...$data, 'updated_by' => $request->user()->id]
        );

        return response()->json([
            'data' => new MedicalHistoryResource($history->load('updatedBy')),
        ]);
    }

    public function showDentalHistory(Patient $patient): JsonResponse
    {
        $this->authorize('viewClinical', $patient);

        $history = $patient->dentalHistory;

        return response()->json([
            'data' => $history ? new DentalHistoryResource($history) : null,
        ]);
    }

    public function upsertDentalHistory(Request $request, Patient $patient): JsonResponse
    {
        $this->authorize('updateClinical', $patient);

        $data = $request->validate([
            'last_dental_visit' => ['nullable', 'date'],
            'chief_complaint_at_registration' => ['nullable', 'string'],
            'previous_treatments' => ['nullable', 'string'],
            'habits' => ['nullable', 'string'],
            'notes' => ['nullable', 'string'],
        ]);

        $history = $patient->dentalHistory()->updateOrCreate(
            ['patient_id' => $patient->id],
            [...$data, 'updated_by' => $request->user()->id]
        );

        return response()->json([
            'data' => new DentalHistoryResource($history),
        ]);
    }
}
