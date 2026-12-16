<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Resources\DentalHistoryResource;
use App\Http\Resources\EmergencyContactResource;
use App\Http\Resources\MedicalHistoryResource;
use App\Http\Resources\PatientDetailResource;
use App\Http\Resources\PatientResource;
use App\Models\EmergencyContact;
use App\Models\Patient;
use App\Rules\UgandaPhone;
use App\Services\SequenceService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class PatientController extends Controller
{
    public function __construct(private readonly SequenceService $sequences) {}

    public function index(Request $request): JsonResponse
    {
        $this->authorize('viewAny', Patient::class);

        $query = Patient::query()->with('medicalHistory');

        if ($search = trim((string) $request->query('search', ''))) {
            $query->where(function ($q) use ($search) {
                $q->where('first_name', 'like', "%{$search}%")
                    ->orWhere('last_name', 'like', "%{$search}%")
                    ->orWhere('phone', 'like', "%{$search}%")
                    ->orWhere('patient_number', 'like', "%{$search}%");
            });
        }

        $sort = (string) $request->query('sort', '-created_at');
        $direction = str_starts_with($sort, '-') ? 'desc' : 'asc';
        $column = ltrim($sort, '-');
        if (in_array($column, ['created_at', 'first_name', 'last_name', 'patient_number'], true)) {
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
                $nameMatch = $first !== '' && $last !== ''
                    && strtolower($p->first_name) === strtolower($first)
                    && strtolower($p->last_name) === strtolower($last);

                $matches[] = [
                    'id' => $p->id,
                    'patient_number' => $p->patient_number,
                    'full_name' => $p->full_name,
                    'phone' => $p->phone,
                    'date_of_birth' => $p->date_of_birth?->format('Y-m-d'),
                    'reason' => $phoneMatch && $nameMatch
                        ? 'Matching name and phone number'
                        : ($phoneMatch ? 'Matching phone number' : 'Matching full name'),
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
        ]);

        $patient = Patient::create([
            ...$data,
            'patient_number' => $this->sequences->next('patient', 'TD-', 6, 101),
            'registered_by' => $request->user()->id,
        ]);

        return response()->json([
            'data' => new PatientResource($patient->load('medicalHistory')),
        ], 201);
    }

    public function show(Patient $patient): JsonResponse
    {
        $this->authorize('view', $patient);

        $patient->load(['emergencyContacts', 'medicalHistory.updatedBy', 'dentalHistory']);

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
        ]);

        $patient->update($data);

        return response()->json([
            'data' => new PatientResource($patient->fresh()->load('medicalHistory')),
        ]);
    }

    public function destroy(Patient $patient): JsonResponse
    {
        $this->authorize('delete', $patient);

        $patient->delete();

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
