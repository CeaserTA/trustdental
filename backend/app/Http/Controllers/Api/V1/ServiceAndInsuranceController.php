<?php

namespace App\Http\Controllers\Api\V1;

use App\Enums\Role;
use App\Http\Controllers\Controller;
use App\Models\AuditLog;
use App\Models\InsuranceProvider;
use App\Models\InsurerServiceRule;
use App\Models\Patient;
use App\Models\PatientInsurance;
use App\Models\Service;
use App\Services\DashboardAnalyticsService;
use App\Services\PatientSummaryService;
use App\Services\RuleResolver;
use App\Services\WebsiteContent;
use App\Support\ClinicTime;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class ServiceAndInsuranceController extends Controller
{
    public function __construct(
        private readonly RuleResolver $ruleResolver,
        private readonly WebsiteContent $websiteContent,
    ) {}

    public function listServices(Request $request): JsonResponse
    {
        $query = Service::query();
        if ($search = trim((string) $request->query('search', ''))) {
            $query->where(function ($q) use ($search) {
                $q->where('name', 'like', "%{$search}%")
                    ->orWhere('code', 'like', "%{$search}%");
            });
        }
        if ($category = $request->query('category')) {
            $query->where('category', $category);
        }
        if ($itemType = $request->query('item_type')) {
            if (in_array($itemType, Service::ITEM_TYPES, true)) {
                $query->where('item_type', $itemType);
            }
        }
        if ($request->has('is_active')) {
            $query->where('is_active', filter_var($request->query('is_active'), FILTER_VALIDATE_BOOLEAN));
        }

        $services = $query->orderBy('name')->get();
        $includePrices = filter_var($request->query('for_workspace'), FILTER_VALIDATE_BOOLEAN)
            || in_array($request->query('item_type'), [Service::TYPE_SERVICE, Service::TYPE_MEDICINE], true);
        if (! $request->user()->role->canViewBilling() && ! $includePrices) {
            $services->makeHidden('default_price');
        }

        return response()->json(['data' => $services]);
    }

    public function storeService(Request $request): JsonResponse
    {
        abort_unless(in_array($request->user()->role, [Role::Admin, Role::Accountant], true), 403);

        $data = $request->validate([
            'code' => ['required', 'string', 'max:32', 'unique:services,code'],
            'name' => ['required', 'string', 'max:200'],
            'category' => ['required', 'string', 'max:80'],
            'item_type' => ['sometimes', Rule::in(Service::ITEM_TYPES)],
            'strength' => ['nullable', 'string', 'max:80'],
            'unit' => ['nullable', 'string', 'max:40'],
            'default_price' => ['required', 'integer', 'min:0'],
            'is_active' => ['boolean'],
            'out_of_stock' => ['boolean'],
        ]);

        $data['item_type'] = $data['item_type'] ?? Service::TYPE_SERVICE;
        $service = Service::create($data);

        return response()->json(['data' => $service], 201);
    }

    public function updateService(Request $request, Service $service): JsonResponse
    {
        abort_unless(in_array($request->user()->role, [Role::Admin, Role::Accountant], true), 403);

        $data = $request->validate([
            'code' => ['sometimes', 'required', 'string', 'max:32', "unique:services,code,{$service->id}"],
            'name' => ['sometimes', 'required', 'string', 'max:200'],
            'category' => ['sometimes', 'required', 'string', 'max:80'],
            'item_type' => ['sometimes', Rule::in(Service::ITEM_TYPES)],
            'strength' => ['nullable', 'string', 'max:80'],
            'unit' => ['nullable', 'string', 'max:40'],
            'default_price' => ['sometimes', 'required', 'integer', 'min:0'],
            'is_active' => ['boolean'],
            'out_of_stock' => ['boolean'],
        ]);

        $service->update($data);

        return response()->json(['data' => $service->fresh()]);
    }

    public function toggleOutOfStock(Request $request, Service $service): JsonResponse
    {
        abort_unless(
            in_array($request->user()->role, [Role::Admin, Role::Accountant, Role::Receptionist], true),
            403
        );

        $data = $request->validate([
            'out_of_stock' => ['sometimes', 'boolean'],
        ]);

        $before = (bool) $service->out_of_stock;
        $next = array_key_exists('out_of_stock', $data) ? (bool) $data['out_of_stock'] : ! $before;

        $service->update(['out_of_stock' => $next]);

        AuditLog::record(
            action: 'service_stock_toggled',
            auditableType: 'Service',
            auditableId: $service->id,
            oldValues: ['out_of_stock' => $before],
            newValues: ['out_of_stock' => $next, 'user_id' => $request->user()->id],
        );

        return response()->json(['data' => $service->fresh()]);
    }

    public function listProviders(Request $request): JsonResponse
    {
        abort_unless($request->user()->role->canViewBilling(), 403);

        $query = InsuranceProvider::query()->withCount('serviceRules')->orderBy('name');
        if ($request->has('is_active')) {
            $query->where('is_active', filter_var($request->query('is_active'), FILTER_VALIDATE_BOOLEAN));
        }

        $providers = $query->get()->map(fn (InsuranceProvider $p) => $this->formatProvider($p));

        return response()->json(['data' => $providers]);
    }

    public function storeProvider(Request $request): JsonResponse
    {
        abort_unless(in_array($request->user()->role, [Role::Admin, Role::Accountant], true), 403);

        $data = $request->validate($this->providerRules());
        $data = $this->normalizeProviderStrings($data);

        $provider = InsuranceProvider::create($data)->fresh();
        $provider->loadCount('serviceRules');

        $this->clearInsuranceCaches();
        $this->websiteContent->revalidate();

        return response()->json(['data' => $this->formatProvider($provider)], 201);
    }

    public function updateProvider(Request $request, InsuranceProvider $provider): JsonResponse
    {
        abort_unless(in_array($request->user()->role, [Role::Admin, Role::Accountant], true), 403);

        $data = $request->validate($this->providerRules($provider->id));
        $data = $this->normalizeProviderStrings($data);

        $publicBefore = $provider->only(InsuranceProvider::PUBLIC_SITE_FIELDS);
        $provider->update($data);
        $fresh = $provider->fresh();
        $fresh->loadCount('serviceRules');
        $publicAfter = $fresh->only(InsuranceProvider::PUBLIC_SITE_FIELDS);

        $this->clearInsuranceCaches();
        if ($publicBefore != $publicAfter) {
            $this->websiteContent->revalidate();
        }

        return response()->json(['data' => $this->formatProvider($fresh)]);
    }

    public function listProviderRules(Request $request, InsuranceProvider $provider): JsonResponse
    {
        abort_unless($request->user()->role->canViewBilling(), 403);

        $rules = $provider->serviceRules()
            ->with('service')
            ->orderByRaw('service_id IS NULL')
            ->orderBy('category')
            ->orderBy('id')
            ->get()
            ->map(fn (InsurerServiceRule $r) => $this->formatRule($r));

        return response()->json(['data' => $rules]);
    }

    public function storeProviderRule(Request $request, InsuranceProvider $provider): JsonResponse
    {
        abort_unless(in_array($request->user()->role, [Role::Admin, Role::Accountant], true), 403);

        $data = $this->validateRulePayload($request);
        $this->assertNoDuplicateRule($provider->id, $data['service_id'], $data['category']);

        $rule = $provider->serviceRules()->create($data)->load('service');

        return response()->json(['data' => $this->formatRule($rule)], 201);
    }

    public function updateProviderRule(Request $request, InsuranceProvider $provider, InsurerServiceRule $rule): JsonResponse
    {
        abort_unless(in_array($request->user()->role, [Role::Admin, Role::Accountant], true), 403);
        abort_if((int) $rule->insurance_provider_id !== (int) $provider->id, 404);

        $data = $this->validateRulePayload($request, $rule);
        $this->assertNoDuplicateRule($provider->id, $data['service_id'], $data['category'], $rule->id);

        $rule->update($data);
        $rule->load('service');

        return response()->json(['data' => $this->formatRule($rule)]);
    }

    public function destroyProviderRule(Request $request, InsuranceProvider $provider, InsurerServiceRule $rule): JsonResponse
    {
        abort_unless(in_array($request->user()->role, [Role::Admin, Role::Accountant], true), 403);
        abort_if((int) $rule->insurance_provider_id !== (int) $provider->id, 404);

        $rule->delete();

        return response()->json(null, 204);
    }

    public function resolveProviderRule(Request $request, InsuranceProvider $provider): JsonResponse
    {
        abort_unless($request->user()->role->canViewBilling(), 403);

        $data = $request->validate([
            'service_id' => ['required', 'integer', 'exists:services,id'],
        ]);

        return response()->json([
            'data' => $this->ruleResolver->resolve($provider, (int) $data['service_id']),
        ]);
    }

    public function listPatientInsurances(Request $request, Patient $patient): JsonResponse
    {
        abort_unless($request->user()->role->canViewBilling(), 403);

        $items = $patient->insurances()
            ->with(['provider', 'verifiedBy'])
            ->orderByDesc('is_active')
            ->orderByDesc('id')
            ->get()
            ->map(fn (PatientInsurance $ins) => $this->formatPatientInsurance($ins));

        return response()->json(['data' => $items]);
    }

    public function storePatientInsurance(Request $request, Patient $patient): JsonResponse
    {
        abort_unless(
            in_array($request->user()->role, [Role::Admin, Role::Receptionist, Role::Accountant], true),
            403
        );

        $data = $request->validate($this->patientInsuranceRules(isUpdate: false));
        $data = $this->normalizePolicyPayload($data);

        if (trim((string) ($data['member_number'] ?? '')) === '') {
            return response()->json([
                'message' => 'Member number is required.',
                'errors' => ['member_number' => ['Member number is required.']],
            ], 422);
        }

        $provider = InsuranceProvider::find($data['insurance_provider_id']);
        if (! $provider || ! $provider->is_active) {
            return response()->json([
                'message' => 'The selected insurance provider is inactive.',
                'errors' => ['insurance_provider_id' => ['The selected insurance provider is inactive.']],
            ], 422);
        }

        $existingActive = $patient->insurances()
            ->where('insurance_provider_id', $provider->id)
            ->where('is_active', true)
            ->first();

        if ($existingActive) {
            return response()->json([
                'message' => sprintf(
                    'This patient already has an active policy with %s (%s). Edit or deactivate it instead.',
                    $provider->name,
                    $existingActive->member_number !== '' ? 'Member #' . $existingActive->member_number : 'policy #' . $existingActive->id
                ),
                'existing_policy_id' => $existingActive->id,
            ], 409);
        }

        $ins = $patient->insurances()->create([
            ...$data,
            'relationship_to_principal' => $data['relationship_to_principal'] ?? 'self',
            'verification_status' => PatientInsurance::VERIFICATION_UNVERIFIED,
            'is_active' => true,
        ])->load(['provider', 'verifiedBy']);

        $this->clearInsuranceCaches();

        return response()->json(['data' => $this->formatPatientInsurance($ins)], 201);
    }

    public function updatePatientInsurance(Request $request, Patient $patient, PatientInsurance $insurance): JsonResponse
    {
        abort_unless(
            in_array($request->user()->role, [Role::Admin, Role::Receptionist, Role::Accountant], true),
            403
        );
        abort_if((int) $insurance->patient_id !== (int) $patient->id, 404);

        $data = $request->validate($this->patientInsuranceRules(isUpdate: true, existing: $insurance));
        $reason = isset($data['reason']) ? trim((string) $data['reason']) : null;
        unset($data['reason']);
        $data = $this->normalizePolicyPayload($data);

        $isOnlyDeactivating = array_key_exists('is_active', $data)
            && $data['is_active'] === false
            && count($data) === 1;

        if (! $isOnlyDeactivating) {
            $nextMemberNumber = array_key_exists('member_number', $data)
                ? trim((string) $data['member_number'])
                : trim((string) $insurance->member_number);

            if ($nextMemberNumber === '') {
                return response()->json([
                    'message' => 'Member number is required.',
                    'errors' => ['member_number' => ['Member number is required.']],
                ], 422);
            }
        }

        $targetProviderId = (int) ($data['insurance_provider_id'] ?? $insurance->insurance_provider_id);
        $targetActive = array_key_exists('is_active', $data) ? (bool) $data['is_active'] : (bool) $insurance->is_active;

        // Switching to a new provider or reactivating requires an active provider
        if ($targetProviderId !== (int) $insurance->insurance_provider_id || ($targetActive && ! $insurance->is_active)) {
            $targetProvider = InsuranceProvider::find($targetProviderId);
            if (! $targetProvider || ! $targetProvider->is_active) {
                return response()->json([
                    'message' => 'The selected insurance provider is inactive.',
                    'errors' => ['insurance_provider_id' => ['The selected insurance provider is inactive.']],
                ], 422);
            }
        }

        // Enforce one active policy per patient and insurer
        if ($targetActive) {
            $existingActive = $patient->insurances()
                ->where('insurance_provider_id', $targetProviderId)
                ->where('is_active', true)
                ->where('id', '!=', $insurance->id)
                ->first();

            if ($existingActive) {
                $providerName = InsuranceProvider::whereKey($targetProviderId)->value('name') ?? 'this insurer';

                return response()->json([
                    'message' => sprintf(
                        'This patient already has an active policy with %s (%s).',
                        $providerName,
                        $existingActive->member_number !== '' ? 'Member #' . $existingActive->member_number : 'policy #' . $existingActive->id
                    ),
                    'existing_policy_id' => $existingActive->id,
                ], 409);
            }
        }

        // Validate date ordering when only one side was sent
        $effectiveFrom = array_key_exists('valid_from', $data)
            ? $data['valid_from']
            : $insurance->valid_from?->format('Y-m-d');
        $effectiveTo = array_key_exists('valid_to', $data)
            ? $data['valid_to']
            : $insurance->valid_to?->format('Y-m-d');
        if ($effectiveFrom !== null && $effectiveTo !== null && $effectiveTo < $effectiveFrom) {
            return response()->json([
                'message' => 'Valid to date must be on or after valid from date.',
                'errors' => ['valid_to' => ['Valid to date must be on or after valid from date.']],
            ], 422);
        }

        // Detect sensitive field edits on an already-verified policy -> reset to 'unverified'
        $wasVerified = $insurance->verification_status === PatientInsurance::VERIFICATION_VERIFIED;
        $wasActive = (bool) $insurance->is_active;
        $beforeSensitive = $this->snapshotPolicyFields($insurance);

        $changedSensitiveFields = [];
        if ($wasVerified) {
            foreach (PatientInsurance::VERIFICATION_RESET_FIELDS as $field) {
                if (! array_key_exists($field, $data)) {
                    continue;
                }
                $oldVal = $beforeSensitive[$field];
                $newVal = $field === 'insurance_provider_id'
                    ? (int) $data[$field]
                    : ($data[$field] === '' ? null : $data[$field]);
                if ($oldVal !== $newVal) {
                    $changedSensitiveFields[] = $field;
                }
            }
        }

        if ($changedSensitiveFields !== []) {
            $data['verification_status'] = PatientInsurance::VERIFICATION_UNVERIFIED;
            $data['verified_by'] = null;
            $data['verified_at'] = null;
            $data['verification_note'] = null;
        }

        $insurance->update($data);
        $insurance->load(['provider', 'verifiedBy']);

        if ($changedSensitiveFields !== []) {
            AuditLog::record(
                action: 'insurance_verification_reset',
                auditableType: 'PatientInsurance',
                auditableId: $insurance->id,
                oldValues: [
                    'verification_status' => PatientInsurance::VERIFICATION_VERIFIED,
                    ...array_intersect_key($beforeSensitive, array_flip($changedSensitiveFields)),
                ],
                newValues: [
                    'verification_status' => PatientInsurance::VERIFICATION_UNVERIFIED,
                    'changed_fields' => $changedSensitiveFields,
                    'user_id' => $request->user()->id,
                ],
                isFinancial: true
            );
        }

        if ($wasActive !== (bool) $insurance->is_active) {
            AuditLog::record(
                action: $insurance->is_active ? 'insurance_activated' : 'insurance_deactivated',
                auditableType: 'PatientInsurance',
                auditableId: $insurance->id,
                oldValues: ['is_active' => $wasActive],
                newValues: [
                    'is_active' => (bool) $insurance->is_active,
                    'reason' => $reason ?: null,
                    'user_id' => $request->user()->id,
                ],
                isFinancial: true
            );
        }

        $this->clearInsuranceCaches();

        return response()->json(['data' => $this->formatPatientInsurance($insurance)]);
    }

    public function verifyPatientInsurance(Request $request, Patient $patient, PatientInsurance $insurance): JsonResponse
    {
        abort_unless(
            in_array($request->user()->role, [Role::Admin, Role::Receptionist, Role::Accountant], true),
            403
        );
        abort_if((int) $insurance->patient_id !== (int) $patient->id, 404);

        $data = $request->validate([
            'note' => ['required', 'string', 'min:5', 'max:500'],
        ]);

        $note = trim($data['note']);
        if (mb_strlen($note) < 5) {
            return response()->json([
                'message' => 'Verification note must be at least 5 characters.',
                'errors' => ['note' => ['Verification note must be at least 5 characters.']],
            ], 422);
        }

        $insurance->load('provider');

        if (! $insurance->is_active) {
            return response()->json(['message' => 'Cannot verify an inactive insurance policy.'], 422);
        }
        if (! $insurance->provider || ! $insurance->provider->is_active) {
            return response()->json(['message' => 'Cannot verify a policy for an inactive insurance provider.'], 422);
        }
        if ($insurance->memberNumberMissing()) {
            return response()->json([
                'message' => 'Enter the patient\'s member number before verifying this policy.',
                'errors' => ['member_number' => ['Member number is required before verification.']],
            ], 422);
        }

        $oldStatus = $insurance->verification_status ?? PatientInsurance::VERIFICATION_UNVERIFIED;
        $oldNote = $insurance->verification_note;

        $insurance->update([
            'verification_status' => PatientInsurance::VERIFICATION_VERIFIED,
            'verified_by' => $request->user()->id,
            'verified_at' => now(),
            'verification_note' => $note,
        ]);
        $insurance->load(['provider', 'verifiedBy']);

        AuditLog::record(
            action: 'insurance_verified',
            auditableType: 'PatientInsurance',
            auditableId: $insurance->id,
            oldValues: [
                'verification_status' => $oldStatus,
                'verification_note' => $oldNote,
            ],
            newValues: [
                'verification_status' => PatientInsurance::VERIFICATION_VERIFIED,
                'verification_note' => $note,
                'verified_by' => $request->user()->id,
            ],
            isFinancial: true
        );

        $this->clearInsuranceCaches();

        return response()->json(['data' => $this->formatPatientInsurance($insurance)]);
    }

    public function rejectPatientInsuranceVerification(Request $request, Patient $patient, PatientInsurance $insurance): JsonResponse
    {
        abort_unless(
            in_array($request->user()->role, [Role::Admin, Role::Receptionist, Role::Accountant], true),
            403
        );
        abort_if((int) $insurance->patient_id !== (int) $patient->id, 404);

        $data = $request->validate([
            'note' => ['required', 'string', 'min:3', 'max:500'],
        ]);

        $note = trim($data['note']);
        if ($note === '') {
            return response()->json([
                'message' => 'A note is required when rejecting verification.',
                'errors' => ['note' => ['A note is required when rejecting verification.']],
            ], 422);
        }

        $oldStatus = $insurance->verification_status ?? PatientInsurance::VERIFICATION_UNVERIFIED;
        $oldNote = $insurance->verification_note;

        $insurance->update([
            'verification_status' => PatientInsurance::VERIFICATION_REJECTED,
            'verified_by' => $request->user()->id,
            'verified_at' => now(),
            'verification_note' => $note,
        ]);
        $insurance->load(['provider', 'verifiedBy']);

        AuditLog::record(
            action: 'insurance_verification_rejected',
            auditableType: 'PatientInsurance',
            auditableId: $insurance->id,
            oldValues: [
                'verification_status' => $oldStatus,
                'verification_note' => $oldNote,
            ],
            newValues: [
                'verification_status' => PatientInsurance::VERIFICATION_REJECTED,
                'verification_note' => $note,
                'verified_by' => $request->user()->id,
            ],
            isFinancial: true
        );

        $this->clearInsuranceCaches();

        return response()->json(['data' => $this->formatPatientInsurance($insurance)]);
    }

    private function providerRules(?int $ignoreId = null): array
    {
        $uniqueName = $ignoreId
            ? "unique:insurance_providers,name,{$ignoreId}"
            : 'unique:insurance_providers,name';

        $req = $ignoreId ? ['sometimes', 'required'] : ['required'];

        return [
            'name' => [...$req, 'string', 'max:150', $uniqueName],
            'contact' => [...$req, 'string', 'max:150'],
            'notes' => ['nullable', 'string'],
            'is_active' => ['boolean'],
            'covers_consultation' => ['boolean'],
            'default_copay_percent' => ['sometimes', 'integer', 'min:0', 'max:100'],
            'covers_medicines' => ['boolean'],
            'requires_signed_form' => ['boolean'],
            'claim_submission_method' => ['nullable', Rule::in(InsuranceProvider::SUBMISSION_METHODS)],
            'claim_email' => ['nullable', 'email', 'max:150'],
            'portal_url' => ['nullable', 'url', 'max:255'],
            'payment_terms_days' => ['nullable', 'integer', 'min:0', 'max:365'],
            'claim_notes' => ['nullable', 'string'],
        ];
    }

    private function normalizeProviderStrings(array $data): array
    {
        foreach (['name', 'contact', 'notes', 'claim_email', 'portal_url', 'claim_notes'] as $field) {
            if (array_key_exists($field, $data) && is_string($data[$field])) {
                $trimmed = trim($data[$field]);
                $data[$field] = ($trimmed === '' && ! in_array($field, ['name', 'contact'], true)) ? null : $trimmed;
            }
        }
        if (array_key_exists('claim_submission_method', $data) && $data['claim_submission_method'] === '') {
            $data['claim_submission_method'] = null;
        }

        return $data;
    }

    private function validateRulePayload(Request $request, ?InsurerServiceRule $existing = null): array
    {
        $data = $request->validate([
            'service_id' => ['nullable', 'integer', 'exists:services,id'],
            'category' => ['nullable', 'string', 'max:80'],
            'coverage' => ['sometimes', 'required', Rule::in(InsurerServiceRule::COVERAGES)],
            'requires_preauth' => ['sometimes', 'boolean'],
            'notes' => ['nullable', 'string', 'max:1000'],
        ]);

        $serviceId = array_key_exists('service_id', $data)
            ? ($data['service_id'] ? (int) $data['service_id'] : null)
            : ($existing ? ($existing->service_id ? (int) $existing->service_id : null) : null);

        $category = array_key_exists('category', $data)
            ? (trim((string) ($data['category'] ?? '')) ?: null)
            : ($existing ? ($existing->category ?: null) : null);

        if (($serviceId === null && $category === null) || ($serviceId !== null && $category !== null)) {
            abort(response()->json([
                'message' => 'Set either a specific service or a service category, not both.',
                'errors' => ['service_id' => ['Choose either a specific service or a service category.']],
            ], 422));
        }

        return [
            'service_id' => $serviceId,
            'category' => $category,
            'coverage' => $data['coverage'] ?? ($existing?->coverage ?? InsurerServiceRule::COVERAGE_COVERED),
            'requires_preauth' => array_key_exists('requires_preauth', $data)
                ? (bool) $data['requires_preauth']
                : (bool) ($existing?->requires_preauth ?? false),
            'notes' => array_key_exists('notes', $data)
                ? (trim((string) ($data['notes'] ?? '')) ?: null)
                : $existing?->notes,
        ];
    }

    private function assertNoDuplicateRule(int $providerId, ?int $serviceId, ?string $category, ?int $ignoreRuleId = null): void
    {
        $query = InsurerServiceRule::query()->where('insurance_provider_id', $providerId);
        if ($ignoreRuleId !== null) {
            $query->where('id', '!=', $ignoreRuleId);
        }

        if ($serviceId !== null) {
            if ($query->where('service_id', $serviceId)->exists()) {
                abort(response()->json([
                    'message' => 'A rule for this service already exists for this provider.',
                ], 409));
            }
        } elseif ($category !== null) {
            if ($query->whereNull('service_id')->whereRaw('LOWER(category) = ?', [mb_strtolower($category)])->exists()) {
                abort(response()->json([
                    'message' => "A rule for category \"{$category}\" already exists for this provider.",
                ], 409));
            }
        }
    }

    private function patientInsuranceRules(bool $isUpdate, ?PatientInsurance $existing = null): array
    {
        $req = $isUpdate ? ['sometimes', 'required'] : ['required'];

        return [
            'insurance_provider_id' => [...$req, 'integer', 'exists:insurance_providers,id'],
            'member_number' => [...$req, 'string', 'max:100'],
            'policy_number' => ['nullable', 'string', 'max:100'],
            'coverage_notes' => ['nullable', 'string'],
            'relationship_to_principal' => ['sometimes', Rule::in(PatientInsurance::RELATIONSHIPS)],
            'principal_name' => ['nullable', 'string', 'max:150'],
            'principal_member_number' => ['nullable', 'string', 'max:100'],
            'employer_name' => ['nullable', 'string', 'max:150'],
            'scheme_name' => ['nullable', 'string', 'max:150'],
            'valid_from' => ['nullable', 'date_format:Y-m-d'],
            'valid_to' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:valid_from'],
            'copay_percent_override' => ['nullable', 'integer', 'min:0', 'max:100'],
            'is_active' => ['sometimes', 'boolean'],
            'reason' => ['nullable', 'string', 'max:500'],
        ];
    }

    private function normalizePolicyPayload(array $data): array
    {
        $nullableStrings = [
            'policy_number',
            'coverage_notes',
            'principal_name',
            'principal_member_number',
            'employer_name',
            'scheme_name',
        ];

        if (array_key_exists('member_number', $data) && is_string($data['member_number'])) {
            $data['member_number'] = trim($data['member_number']);
        }

        foreach ($nullableStrings as $field) {
            if (array_key_exists($field, $data) && is_string($data[$field])) {
                $trimmed = trim($data[$field]);
                $data[$field] = $trimmed === '' ? null : $trimmed;
            }
        }

        foreach (['valid_from', 'valid_to'] as $dateField) {
            if (array_key_exists($dateField, $data) && $data[$dateField] === '') {
                $data[$dateField] = null;
            }
        }

        return $data;
    }

    private function snapshotPolicyFields(PatientInsurance $ins): array
    {
        return [
            'insurance_provider_id' => (int) $ins->insurance_provider_id,
            'member_number' => $ins->member_number === '' ? null : $ins->member_number,
            'valid_from' => $ins->valid_from?->format('Y-m-d'),
            'valid_to' => $ins->valid_to?->format('Y-m-d'),
            'relationship_to_principal' => $ins->relationship_to_principal ?? 'self',
            'principal_name' => $ins->principal_name,
            'principal_member_number' => $ins->principal_member_number,
        ];
    }

    private function formatProvider(InsuranceProvider $p): array
    {
        return [
            'id' => $p->id,
            'name' => $p->name,
            'contact' => $p->contact,
            'notes' => $p->notes,
            'is_active' => (bool) $p->is_active,
            'covers_consultation' => (bool) ($p->covers_consultation ?? true),
            'default_copay_percent' => (int) ($p->default_copay_percent ?? 0),
            'covers_medicines' => (bool) ($p->covers_medicines ?? true),
            'requires_signed_form' => (bool) ($p->requires_signed_form ?? true),
            'claim_submission_method' => $p->claim_submission_method,
            'claim_email' => $p->claim_email,
            'portal_url' => $p->portal_url,
            'payment_terms_days' => $p->payment_terms_days !== null ? (int) $p->payment_terms_days : null,
            'claim_notes' => $p->claim_notes,
            'service_rules_count' => isset($p->service_rules_count) ? (int) $p->service_rules_count : null,
        ];
    }

    private function formatRule(InsurerServiceRule $rule): array
    {
        return [
            'id' => $rule->id,
            'insurance_provider_id' => (int) $rule->insurance_provider_id,
            'service_id' => $rule->service_id !== null ? (int) $rule->service_id : null,
            'service_code' => $rule->service?->code,
            'service_name' => $rule->service?->name,
            'category' => $rule->category,
            'coverage' => $rule->coverage,
            'requires_preauth' => (bool) $rule->requires_preauth,
            'notes' => $rule->notes,
        ];
    }

    private function formatPatientInsurance(PatientInsurance $ins): array
    {
        $fmt = fn ($dt) => $dt ? $dt->copy()->setTimezone(ClinicTime::ZONE)->toIso8601String() : null;

        return [
            'id' => $ins->id,
            'patient_id' => (int) $ins->patient_id,
            'insurance_provider_id' => (int) $ins->insurance_provider_id,
            'provider_name' => $ins->provider?->name ?? '',
            'provider_is_active' => (bool) ($ins->provider?->is_active ?? false),
            'covers_consultation' => (bool) ($ins->provider?->covers_consultation ?? false),
            'provider_default_copay_percent' => (int) ($ins->provider?->default_copay_percent ?? 0),
            'member_number' => $ins->member_number,
            'member_number_missing' => $ins->memberNumberMissing(),
            'policy_number' => $ins->policy_number,
            'coverage_notes' => $ins->coverage_notes,
            'relationship_to_principal' => $ins->relationship_to_principal ?? 'self',
            'principal_name' => $ins->principal_name,
            'principal_member_number' => $ins->principal_member_number,
            'employer_name' => $ins->employer_name,
            'scheme_name' => $ins->scheme_name,
            'valid_from' => $ins->valid_from?->format('Y-m-d'),
            'valid_to' => $ins->valid_to?->format('Y-m-d'),
            'copay_percent_override' => $ins->copay_percent_override !== null ? (int) $ins->copay_percent_override : null,
            'verification_status' => $ins->verification_status ?? PatientInsurance::VERIFICATION_UNVERIFIED,
            'verified_by' => $ins->verified_by !== null ? (int) $ins->verified_by : null,
            'verified_by_name' => $ins->verifiedBy?->name,
            'verified_at' => $fmt($ins->verified_at),
            'verification_note' => $ins->verification_note,
            'is_active' => (bool) $ins->is_active,
            'eligibility' => $ins->eligibility(),
        ];
    }

    private function clearInsuranceCaches(): void
    {
        PatientSummaryService::clearCache();
        DashboardAnalyticsService::clearCache();
    }
}
