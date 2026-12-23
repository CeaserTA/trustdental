<?php

namespace App\Http\Controllers\Api\V1;

use App\Enums\Role;
use App\Http\Controllers\Controller;
use App\Http\Resources\TreatmentPlanItemResource;
use App\Http\Resources\TreatmentPlanResource;
use App\Models\AuditLog;
use App\Models\Invoice;
use App\Models\Patient;
use App\Models\Service;
use App\Models\TreatmentPlan;
use App\Models\TreatmentPlanItem;
use App\Models\Visit;
use App\Services\DoctorWorkspaceService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class TreatmentPlanController extends Controller
{
    public function __construct(private readonly DoctorWorkspaceService $workspace) {}

    public function index(Request $request, Patient $patient): JsonResponse
    {
        $this->authorize('viewAny', TreatmentPlan::class);

        $plans = $patient->treatmentPlans()
            ->with(['dentist', 'items'])
            ->orderByDesc('created_at')
            ->get();

        return response()->json([
            'data' => TreatmentPlanResource::collection($plans)->resolve($request),
        ]);
    }

    public function store(Request $request, Patient $patient): JsonResponse
    {
        $this->authorize('create', TreatmentPlan::class);
        $canPrice = $request->user()->role->canViewBilling();

        $data = $request->validate([
            'title' => ['required', 'string', 'max:255'],
            'notes' => ['nullable', 'string'],
            'items' => ['nullable', 'array'],
            'items.*.service_id' => ['nullable', 'integer'],
            'items.*.tooth_number' => ['nullable', 'string', 'max:32'],
            'items.*.description' => ['required', 'string', 'max:255'],
            'items.*.quantity' => ['required', 'integer', 'min:1'],
            'items.*.unit_price' => $canPrice ? ['required', 'integer', 'min:0'] : ['exclude'],
        ]);

        $plan = DB::transaction(function () use ($patient, $request, $data, $canPrice) {
            $plan = $patient->treatmentPlans()->create([
                'dentist_id' => $request->user()->id,
                'title' => $data['title'],
                'status' => 'proposed',
                'notes' => $data['notes'] ?? null,
            ]);

            foreach ($data['items'] ?? [] as $item) {
                $plan->items()->create([
                    'service_id' => $item['service_id'] ?? null,
                    'tooth_number' => $item['tooth_number'] ?? null,
                    'description' => $item['description'],
                    'quantity' => (int) $item['quantity'],
                    'unit_price' => $this->procedurePrice($item, $canPrice),
                    'status' => 'planned',
                ]);
            }

            return $plan;
        });

        return response()->json([
            'data' => new TreatmentPlanResource($plan->load(['dentist', 'items'])),
        ], 201);
    }

    public function update(Request $request, TreatmentPlan $treatmentPlan): JsonResponse
    {
        $this->authorize('update', $treatmentPlan);

        $data = $request->validate([
            'title' => ['sometimes', 'required', 'string', 'max:255'],
            'status' => ['sometimes', 'required', Rule::in(TreatmentPlan::STATUSES)],
            'notes' => ['nullable', 'string'],
        ]);

        $treatmentPlan->update($data);

        return response()->json([
            'data' => new TreatmentPlanResource($treatmentPlan->fresh()->load(['dentist', 'items'])),
        ]);
    }

    public function addItem(Request $request, TreatmentPlan $treatmentPlan): JsonResponse
    {
        $this->authorize('update', $treatmentPlan);
        $canPrice = $request->user()->role->canViewBilling();

        $data = $request->validate([
            'service_id' => ['nullable', 'integer'],
            'tooth_number' => ['nullable', 'string', 'max:32'],
            'description' => ['required', 'string', 'max:255'],
            'quantity' => ['required', 'integer', 'min:1'],
            'unit_price' => $canPrice ? ['required', 'integer', 'min:0'] : ['exclude'],
        ]);

        $item = $treatmentPlan->items()->create([
            'service_id' => $data['service_id'] ?? null,
            'tooth_number' => $data['tooth_number'] ?? null,
            'description' => $data['description'],
            'quantity' => (int) $data['quantity'],
            'unit_price' => $this->procedurePrice($data, $canPrice),
            'status' => 'planned',
        ]);

        return response()->json([
            'data' => new TreatmentPlanItemResource($item),
        ], 201);
    }

    public function completeItem(Request $request, TreatmentPlanItem $item): JsonResponse
    {
        $this->authorize('update', $item->treatmentPlan);

        if ($item->status === 'cancelled') {
            return response()->json([
                'message' => 'This procedure was cancelled. Reopen it before completing it.',
            ], 409);
        }

        if ($item->status === 'completed') {
            return response()->json([
                'data' => new TreatmentPlanItemResource($item),
            ]);
        }

        $data = $request->validate([
            'visit_id' => ['nullable', 'integer', 'exists:visits,id'],
            'historical_reason' => ['nullable', 'string', 'min:3', 'max:500'],
            'reason' => ['nullable', 'string', 'min:3', 'max:500'],
        ]);

        $user = $request->user();
        $patientId = $item->treatmentPlan->patient_id;

        $activeVisitQuery = Visit::query()
            ->where('patient_id', $patientId)
            ->where('status', Visit::STATUS_WITH_DOCTOR)
            ->orderByDesc('started_at');

        if ($user->role === Role::Dentist) {
            $activeVisitQuery->where('dentist_id', $user->id);
        }

        $activeVisit = $activeVisitQuery->first();
        $historicalReason = trim((string) ($data['historical_reason'] ?? $data['reason'] ?? ''));

        if ($activeVisit) {
            DB::transaction(function () use ($item, $activeVisit, $user) {
                $item->update([
                    'status' => 'completed',
                    'completed_at' => now(),
                    'visit_id' => $activeVisit->id,
                ]);
                $this->workspace->syncFromPlanItem($activeVisit, $item->fresh(), $user);
                $this->syncPlanStatus($item->treatmentPlan);
            });
        } elseif ($user->role === Role::Admin && $historicalReason !== '') {
            DB::transaction(function () use ($item, $data, $patientId, $historicalReason, $user) {
                $item->update([
                    'status' => 'completed',
                    'completed_at' => now(),
                    'visit_id' => $data['visit_id'] ?? $item->visit_id,
                ]);

                AuditLog::record(
                    action: 'treatment_plan_item_historical_completed',
                    auditableType: 'TreatmentPlanItem',
                    auditableId: $item->id,
                    newValues: [
                        'treatment_plan_id' => $item->treatment_plan_id,
                        'patient_id' => $patientId,
                        'visit_id' => $item->visit_id,
                        'reason' => $historicalReason,
                        'user_id' => $user->id,
                    ]
                );
                $this->syncPlanStatus($item->treatmentPlan);
            });
        } else {
            return response()->json([
                'message' => 'Start the visit first.',
            ], 409);
        }

        return response()->json([
            'data' => new TreatmentPlanItemResource($item->fresh()),
        ]);
    }

    public function cancelItem(Request $request, TreatmentPlanItem $item): JsonResponse
    {
        $this->authorize('update', $item->treatmentPlan);

        if ($item->billed_invoice_id !== null) {
            $invoiceNumber = Invoice::whereKey($item->billed_invoice_id)->value('invoice_number')
                ?? ('#' . $item->billed_invoice_id);

            return response()->json([
                'message' => "This procedure has already been billed on invoice {$invoiceNumber} and cannot be cancelled.",
            ], 409);
        }

        DB::transaction(function () use ($item, $request) {
            $this->workspace->removeForCancelledPlanItem($item, $request->user());
            $item->update(['status' => 'cancelled']);
            $this->syncPlanStatus($item->treatmentPlan);
        });

        return response()->json([
            'data' => new TreatmentPlanItemResource($item->fresh()),
        ]);
    }

    private function procedurePrice(array $procedure, bool $canPrice): int
    {
        if ($canPrice) {
            return (int) $procedure['unit_price'];
        }

        return isset($procedure['service_id'])
            ? (int) Service::whereKey($procedure['service_id'])->value('default_price')
            : 0;
    }

    private function syncPlanStatus(TreatmentPlan $plan): void
    {
        $items = $plan->items()->get();
        if ($items->isEmpty()) {
            return;
        }

        $active = $items->where('status', '!=', 'cancelled');
        if ($active->isEmpty()) {
            $plan->update(['status' => 'cancelled']);
            return;
        }

        $completedCount = $active->where('status', 'completed')->count();
        if ($completedCount === $active->count()) {
            $plan->update(['status' => 'completed']);
        } elseif ($completedCount > 0 && in_array($plan->status, ['proposed', 'accepted'], true)) {
            $plan->update(['status' => 'in_progress']);
        }
    }
}
