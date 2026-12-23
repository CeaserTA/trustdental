<?php

namespace App\Http\Controllers\Api\V1;

use App\Enums\Role;
use App\Http\Controllers\Controller;
use App\Http\Resources\VisitResource;
use App\Models\AuditLog;
use App\Models\Prescription;
use App\Models\PrescriptionItem;
use App\Models\Setting;
use App\Models\TreatmentPlanItem;
use App\Models\Visit;
use App\Models\VisitService;
use App\Rules\FdiTooth;
use App\Services\DoctorWorkspaceService;
use App\Support\ClinicTime;
use Barryvdh\DomPDF\Facade\Pdf;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\DB;

class DoctorWorkspaceController extends Controller
{
    public function __construct(private readonly DoctorWorkspaceService $workspace) {}

    public function listServices(Request $request, Visit $visit): JsonResponse
    {
        $this->workspace->assertCanView($visit, $request->user());

        $services = $visit->visitServices()->with('treatmentPlanItem')->get();

        return response()->json([
            'data' => $services->map(fn (VisitService $vs) => $this->formatVisitService($vs))->values()->all(),
            'summary' => $this->workspace->summarize($visit),
        ]);
    }

    public function addService(Request $request, Visit $visit): JsonResponse
    {
        $data = $request->validate([
            'service_id' => ['required', 'integer', 'exists:services,id'],
            'quantity' => ['sometimes', 'integer', 'min:1', 'max:99'],
            'tooth_number' => ['nullable', 'string', 'max:16', new FdiTooth()],
            'edit_reason' => ['nullable', 'string', 'max:500'],
        ]);

        $visitService = $this->workspace->addService($visit, $request->user(), $data);

        return response()->json([
            'data' => $this->formatVisitService($visitService),
            'summary' => $this->workspace->summarize($visit->fresh(['visitServices', 'prescription.items'])),
        ], 201);
    }

    public function addFromPlanItem(Request $request, Visit $visit): JsonResponse
    {
        $data = $request->validate([
            'treatment_plan_item_id' => ['required', 'integer', 'exists:treatment_plan_items,id'],
            'edit_reason' => ['nullable', 'string', 'max:500'],
        ]);

        $this->workspace->assertCanEdit($visit, $request->user(), $data['edit_reason'] ?? null);

        $planItem = TreatmentPlanItem::with('treatmentPlan')->findOrFail($data['treatment_plan_item_id']);
        if ($planItem->treatmentPlan->patient_id !== $visit->patient_id) {
            return response()->json(['message' => 'This treatment plan item belongs to a different patient.'], 422);
        }
        if ($planItem->status === 'cancelled') {
            return response()->json(['message' => 'This procedure was cancelled and cannot be marked performed.'], 409);
        }

        $visitService = DB::transaction(function () use ($visit, $planItem, $request) {
            if ($planItem->status !== 'completed') {
                $planItem->update([
                    'status' => 'completed',
                    'completed_at' => now(),
                    'visit_id' => $visit->id,
                ]);
                $plan = $planItem->treatmentPlan;
                $active = $plan->items()->where('status', '!=', 'cancelled')->get();
                if ($active->isNotEmpty()) {
                    $completedCount = $active->where('status', 'completed')->count();
                    if ($completedCount === $active->count()) {
                        $plan->update(['status' => 'completed']);
                    } elseif ($completedCount > 0 && in_array($plan->status, ['proposed', 'accepted'], true)) {
                        $plan->update(['status' => 'in_progress']);
                    }
                }
            }

            return $this->workspace->syncFromPlanItem($visit, $planItem->fresh(), $request->user());
        });

        if (! $visitService) {
            return response()->json(['message' => 'This treatment plan item is not linked to an active clinical service.'], 422);
        }

        return response()->json([
            'data' => $this->formatVisitService($visitService),
            'summary' => $this->workspace->summarize($visit->fresh(['visitServices', 'prescription.items'])),
        ], 201);
    }

    public function updateService(Request $request, Visit $visit, VisitService $visitService): JsonResponse
    {
        $data = $request->validate([
            'quantity' => ['sometimes', 'integer', 'min:1', 'max:99'],
            'tooth_number' => ['nullable', 'string', 'max:16', new FdiTooth()],
            'edit_reason' => ['nullable', 'string', 'max:500'],
        ]);

        $updated = $this->workspace->updateService($visit, $visitService, $request->user(), $data);

        return response()->json([
            'data' => $this->formatVisitService($updated),
            'summary' => $this->workspace->summarize($visit->fresh(['visitServices', 'prescription.items'])),
        ]);
    }

    public function deleteService(Request $request, Visit $visit, VisitService $visitService): JsonResponse
    {
        $editReason = $request->input('edit_reason') ?? $request->query('edit_reason');
        $this->workspace->removeService($visit, $visitService, $request->user(), is_string($editReason) ? $editReason : null);

        return response()->json([
            'summary' => $this->workspace->summarize($visit->fresh(['visitServices', 'prescription.items'])),
        ]);
    }

    public function showPrescription(Request $request, Visit $visit): JsonResponse
    {
        $this->workspace->assertCanView($visit, $request->user());

        $prescription = $visit->prescription()->with('items')->first();

        return response()->json([
            'data' => $prescription ? $this->formatPrescription($prescription) : null,
            'summary' => $this->workspace->summarize($visit),
        ]);
    }

    public function updatePrescription(Request $request, Visit $visit): JsonResponse
    {
        $data = $request->validate([
            'notes' => ['nullable', 'string', 'max:2000'],
            'edit_reason' => ['nullable', 'string', 'max:500'],
        ]);

        $prescription = $this->workspace->upsertPrescriptionNotes(
            $visit,
            $request->user(),
            $data['notes'] ?? null,
            $data['edit_reason'] ?? null
        );

        return response()->json([
            'data' => $this->formatPrescription($prescription),
            'summary' => $this->workspace->summarize($visit->fresh(['visitServices', 'prescription.items'])),
        ]);
    }

    public function addPrescriptionItem(Request $request, Visit $visit): JsonResponse
    {
        $data = $request->validate([
            'service_id' => ['nullable', 'integer', 'exists:services,id'],
            'medicine_name' => ['required_without:service_id', 'nullable', 'string', 'max:200'],
            'strength' => ['nullable', 'string', 'max:80'],
            'unit' => ['nullable', 'string', 'max:40'],
            'dose' => ['required', 'string', 'max:120'],
            'frequency' => ['required', 'string', 'max:120'],
            'duration_days' => ['nullable', 'integer', 'min:1', 'max:365'],
            'quantity' => ['required', 'integer', 'min:1', 'max:999'],
            'instructions' => ['nullable', 'string', 'max:500'],
            'supplied_by_clinic' => ['sometimes', 'nullable', 'boolean'],
            'acknowledge_allergy' => ['sometimes', 'boolean'],
            'edit_reason' => ['nullable', 'string', 'max:500'],
        ]);

        $result = $this->workspace->addPrescriptionItem($visit, $request->user(), $data);

        return response()->json([
            'data' => $this->formatPrescriptionItem($result['item']),
            'prescription' => $this->formatPrescription($result['prescription']),
            'allergy_warning' => $result['allergy_warning'],
            'allergy_warning_message' => $result['allergy_warning_message'],
            'out_of_stock_warning' => $result['out_of_stock_warning'],
            'summary' => $this->workspace->summarize($visit->fresh(['visitServices', 'prescription.items'])),
        ], 201);
    }

    public function updatePrescriptionItem(Request $request, Visit $visit, PrescriptionItem $item): JsonResponse
    {
        $data = $request->validate([
            'dose' => ['sometimes', 'required', 'string', 'max:120'],
            'frequency' => ['sometimes', 'required', 'string', 'max:120'],
            'duration_days' => ['nullable', 'integer', 'min:1', 'max:365'],
            'quantity' => ['sometimes', 'integer', 'min:1', 'max:999'],
            'instructions' => ['nullable', 'string', 'max:500'],
            'supplied_by_clinic' => ['sometimes', 'boolean'],
            'edit_reason' => ['nullable', 'string', 'max:500'],
        ]);

        $updated = $this->workspace->updatePrescriptionItem($visit, $item, $request->user(), $data);

        return response()->json([
            'data' => $this->formatPrescriptionItem($updated),
            'summary' => $this->workspace->summarize($visit->fresh(['visitServices', 'prescription.items'])),
        ]);
    }

    public function deletePrescriptionItem(Request $request, Visit $visit, PrescriptionItem $item): JsonResponse
    {
        $editReason = $request->input('edit_reason') ?? $request->query('edit_reason');
        $this->workspace->removePrescriptionItem($visit, $item, $request->user(), is_string($editReason) ? $editReason : null);

        return response()->json([
            'summary' => $this->workspace->summarize($visit->fresh(['visitServices', 'prescription.items'])),
        ]);
    }

    /**
     * Generate an A5 prescription PDF using the same DomPDF pattern as receipts.
     * Allowed: Dentist (own), Receptionist, Admin. Accountant -> 403.
     * Updates printed_at (UTC) and logs an audit entry on every print.
     */
    public function prescriptionPdf(Request $request, Prescription $prescription): Response
    {
        $user = $request->user();
        abort_if($user->role === Role::Accountant, 403);
        if ($user->role === Role::Dentist && $prescription->dentist_id !== $user->id) {
            abort(403, 'You can only print your own prescriptions.');
        }

        $prescription->load(['patient', 'dentist', 'visit', 'items']);
        $prescription->update(['printed_at' => now()]);

        AuditLog::record(
            action: 'prescription_printed',
            auditableType: 'Prescription',
            auditableId: $prescription->id,
            newValues: [
                'visit_id' => $prescription->visit_id,
                'patient_id' => $prescription->patient_id,
                'items_count' => $prescription->items->count(),
                'user_id' => $user->id,
            ],
        );

        $clinic = Setting::pluck('value', 'key')->all();
        $logoPath = public_path('logo.png');
        $logoDataUri = is_file($logoPath)
            ? 'data:image/png;base64,' . base64_encode((string) file_get_contents($logoPath))
            : null;

        $printedAtKampala = ClinicTime::now();
        $patientAge = $prescription->patient?->date_of_birth
            ? (int) $prescription->patient->date_of_birth->diffInYears($printedAtKampala)
            : null;

        $pdf = Pdf::loadView('pdf.prescription', [
            'prescription' => $prescription,
            'clinic' => $clinic,
            'logoDataUri' => $logoDataUri,
            'printedAtKampala' => $printedAtKampala,
            'patientAge' => $patientAge,
        ])->setPaper('a5', 'portrait');

        return $pdf->stream("RX-{$prescription->id}.pdf");
    }

    private function formatVisitService(VisitService $vs): array
    {
        return [
            'id' => $vs->id,
            'visit_id' => $vs->visit_id,
            'service_id' => $vs->service_id,
            'description' => $vs->description,
            'tooth_number' => $vs->tooth_number,
            'quantity' => (int) $vs->quantity,
            'unit_price' => (int) $vs->unit_price,
            'line_total' => $vs->lineTotal(),
            'treatment_plan_item_id' => $vs->treatment_plan_item_id,
            'billed_invoice_id' => $vs->billed_invoice_id,
            'is_billed' => $vs->isBilled(),
        ];
    }

    private function formatPrescription(Prescription $prescription): array
    {
        $fmt = fn ($dt) => $dt ? $dt->copy()->setTimezone(ClinicTime::ZONE)->toIso8601String() : null;

        return [
            'id' => $prescription->id,
            'visit_id' => $prescription->visit_id,
            'patient_id' => $prescription->patient_id,
            'dentist_id' => $prescription->dentist_id,
            'notes' => $prescription->notes,
            'printed_at' => $fmt($prescription->printed_at),
            'items' => $prescription->items->map(fn (PrescriptionItem $i) => $this->formatPrescriptionItem($i))->values()->all(),
        ];
    }

    private function formatPrescriptionItem(PrescriptionItem $item): array
    {
        return [
            'id' => $item->id,
            'prescription_id' => $item->prescription_id,
            'service_id' => $item->service_id,
            'medicine_name' => $item->medicine_name,
            'strength' => $item->strength,
            'unit' => $item->unit,
            'dose' => $item->dose,
            'frequency' => $item->frequency,
            'duration_days' => $item->duration_days,
            'quantity' => (int) $item->quantity,
            'instructions' => $item->instructions,
            'supplied_by_clinic' => (bool) $item->supplied_by_clinic,
            'unit_price' => (int) $item->unit_price,
            'line_total' => $item->lineTotal(),
            'billed_invoice_id' => $item->billed_invoice_id,
        ];
    }
}
