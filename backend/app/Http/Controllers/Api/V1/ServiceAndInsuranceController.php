<?php

namespace App\Http\Controllers\Api\V1;

use App\Enums\Role;
use App\Http\Controllers\Controller;
use App\Models\AuditLog;
use App\Models\InsuranceProvider;
use App\Models\Patient;
use App\Models\PatientInsurance;
use App\Models\Service;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class ServiceAndInsuranceController extends Controller
{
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

        return response()->json([
            'data' => InsuranceProvider::orderBy('name')->get(),
        ]);
    }

    public function storeProvider(Request $request): JsonResponse
    {
        abort_unless(in_array($request->user()->role, [Role::Admin, Role::Accountant], true), 403);

        $data = $request->validate([
            'name' => ['required', 'string', 'max:150', 'unique:insurance_providers,name'],
            'contact' => ['required', 'string', 'max:150'],
            'notes' => ['nullable', 'string'],
            'is_active' => ['boolean'],
            'covers_consultation' => ['boolean'],
        ]);

        return response()->json(['data' => InsuranceProvider::create($data)], 201);
    }

    public function updateProvider(Request $request, InsuranceProvider $provider): JsonResponse
    {
        abort_unless(in_array($request->user()->role, [Role::Admin, Role::Accountant], true), 403);

        $data = $request->validate([
            'name' => ['sometimes', 'required', 'string', 'max:150', "unique:insurance_providers,name,{$provider->id}"],
            'contact' => ['sometimes', 'required', 'string', 'max:150'],
            'notes' => ['nullable', 'string'],
            'is_active' => ['boolean'],
            'covers_consultation' => ['boolean'],
        ]);

        $provider->update($data);

        return response()->json(['data' => $provider->fresh()]);
    }

    public function listPatientInsurances(Request $request, Patient $patient): JsonResponse
    {
        abort_unless($request->user()->role->canViewBilling(), 403);

        $items = $patient->insurances()->with('provider')->get()->map(fn ($ins) => [
            'id' => $ins->id,
            'patient_id' => $ins->patient_id,
            'insurance_provider_id' => $ins->insurance_provider_id,
            'provider_name' => $ins->provider?->name ?? '',
            'provider_is_active' => (bool) ($ins->provider?->is_active ?? false),
            'covers_consultation' => (bool) ($ins->provider?->covers_consultation ?? false),
            'member_number' => $ins->member_number,
            'policy_number' => $ins->policy_number,
            'coverage_notes' => $ins->coverage_notes,
            'is_active' => (bool) $ins->is_active,
        ]);

        return response()->json(['data' => $items]);
    }

    public function storePatientInsurance(Request $request, Patient $patient): JsonResponse
    {
        abort_unless(
            in_array($request->user()->role, [Role::Admin, Role::Receptionist, Role::Accountant], true),
            403
        );

        $data = $request->validate([
            'insurance_provider_id' => ['required', 'integer', 'exists:insurance_providers,id'],
            'member_number' => ['required', 'string', 'max:100'],
            'policy_number' => ['nullable', 'string', 'max:100'],
            'coverage_notes' => ['nullable', 'string'],
        ]);

        $ins = $patient->insurances()->create([...$data, 'is_active' => true])->load('provider');

        return response()->json([
            'data' => [
                'id' => $ins->id,
                'patient_id' => $ins->patient_id,
                'insurance_provider_id' => $ins->insurance_provider_id,
                'provider_name' => $ins->provider?->name ?? '',
                'member_number' => $ins->member_number,
                'policy_number' => $ins->policy_number,
                'coverage_notes' => $ins->coverage_notes,
                'is_active' => (bool) $ins->is_active,
            ],
        ], 201);
    }

    public function updatePatientInsurance(Request $request, Patient $patient, PatientInsurance $insurance): JsonResponse
    {
        abort_unless(
            in_array($request->user()->role, [Role::Admin, Role::Receptionist, Role::Accountant], true),
            403
        );
        abort_if($insurance->patient_id !== $patient->id, 404);

        $data = $request->validate([
            'member_number' => ['sometimes', 'required', 'string', 'max:100'],
            'policy_number' => ['nullable', 'string', 'max:100'],
            'coverage_notes' => ['nullable', 'string'],
            'is_active' => ['boolean'],
        ]);

        $insurance->update($data);
        $insurance->load('provider');

        return response()->json([
            'data' => [
                'id' => $insurance->id,
                'patient_id' => $insurance->patient_id,
                'insurance_provider_id' => $insurance->insurance_provider_id,
                'provider_name' => $insurance->provider?->name ?? '',
                'member_number' => $insurance->member_number,
                'policy_number' => $insurance->policy_number,
                'coverage_notes' => $insurance->coverage_notes,
                'is_active' => (bool) $insurance->is_active,
            ],
        ]);
    }
}
