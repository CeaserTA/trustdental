<?php

namespace App\Services;

use App\Enums\Role;
use App\Models\AuditLog;
use App\Models\Patient;
use App\Models\Prescription;
use App\Models\PrescriptionItem;
use App\Models\Service;
use App\Models\TreatmentPlanItem;
use App\Models\User;
use App\Models\Visit;
use App\Models\VisitService;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpKernel\Exception\HttpException;

class DoctorWorkspaceService
{
    /**
     * Assert that $actor may view clinical workspace data for $visit.
     * Allowed: Admin, Receptionist (read-only), assigned Dentist. Accountant -> 403.
     */
    public function assertCanView(Visit $visit, User $actor): void
    {
        if ($actor->role === Role::Accountant) {
            throw new HttpException(403, 'Accountants cannot access clinical visit or prescription records.');
        }

        if ($actor->role === Role::Dentist && $visit->dentist_id !== $actor->id) {
            throw new HttpException(403, 'You can only view your own visits.');
        }
    }

    /**
     * Assert that $actor may modify services performed or prescription lines on $visit.
     * - Only assigned Dentist or Admin while status === with_doctor.
     * - After send-to-billing (or outside with_doctor), locked: only Admin may edit with a required reason.
     * - Receptionist and Accountant -> 403.
     *
     * @return bool true if this is a locked-visit Admin override edit
     */
    public function assertCanEdit(Visit $visit, User $actor, ?string $editReason = null): bool
    {
        if (in_array($actor->role, [Role::Accountant, Role::Receptionist], true)) {
            throw new HttpException(403, 'You do not have permission to edit clinical visit items.');
        }

        if ($actor->role === Role::Dentist && $visit->dentist_id !== $actor->id) {
            throw new HttpException(403, 'Only the assigned dentist may edit this visit.');
        }

        $isLocked = $visit->status !== Visit::STATUS_WITH_DOCTOR;
        if (! $isLocked) {
            return false;
        }

        if ($actor->role !== Role::Admin) {
            throw new HttpException(
                409,
                "Visit records are locked because this visit's status is '{$visit->status}'."
            );
        }

        $cleanReason = trim((string) $editReason);
        if (mb_strlen($cleanReason) < 3) {
            throw new HttpException(422, 'An edit reason (at least 3 characters) is required to modify a locked visit.');
        }

        return true;
    }

    /**
     * Compute counts and integer UGX totals for a visit's performed services and clinic-supplied medicines.
     */
    public function summarize(Visit $visit): array
    {
        $services = $visit->relationLoaded('visitServices')
            ? $visit->visitServices
            : $visit->visitServices()->get();

        $prescription = $visit->relationLoaded('prescription')
            ? $visit->prescription
            : $visit->prescription()->with('items')->first();

        $prescriptionItems = $prescription
            ? ($prescription->relationLoaded('items') ? $prescription->items : $prescription->items()->get())
            : collect();

        $servicesTotal = (int) $services->sum(fn (VisitService $s) => $s->lineTotal());
        $clinicMedicineItems = $prescriptionItems->filter(fn (PrescriptionItem $i) => (bool) $i->supplied_by_clinic);
        $medicinesTotal = (int) $clinicMedicineItems->sum(fn (PrescriptionItem $i) => $i->lineTotal());

        return [
            'services_count' => $services->count(),
            'services_total' => $servicesTotal,
            'medicines_count' => $prescriptionItems->count(),
            'clinic_medicines_count' => $clinicMedicineItems->count(),
            'medicines_total' => $medicinesTotal,
            'estimated_total' => $servicesTotal + $medicinesTotal,
        ];
    }

    /**
     * Add a performed service to a visit (item_type = 'service' and is_active only).
     * Copies name and default_price at the moment of recording.
     */
    public function addService(Visit $visit, User $actor, array $data): VisitService
    {
        $editReason = $data['edit_reason'] ?? null;
        $isAdminOverride = $this->assertCanEdit($visit, $actor, $editReason);

        $service = Service::query()->find($data['service_id']);
        if (! $service || ! $service->is_active) {
            throw new HttpException(422, 'Choose an active clinical service.');
        }

        if (($service->item_type ?? Service::TYPE_SERVICE) !== Service::TYPE_SERVICE) {
            throw new HttpException(
                422,
                'Only clinical services can be added as performed services. Consultation fees and medicines cannot be added here.'
            );
        }

        return DB::transaction(function () use ($visit, $actor, $service, $data, $isAdminOverride, $editReason) {
            $tooth = isset($data['tooth_number']) && trim((string) $data['tooth_number']) !== ''
                ? trim((string) $data['tooth_number'])
                : null;

            $visitService = VisitService::create([
                'visit_id' => $visit->id,
                'service_id' => $service->id,
                'description' => $service->name,
                'tooth_number' => $tooth,
                'quantity' => max(1, (int) ($data['quantity'] ?? 1)),
                'unit_price' => (int) $service->default_price,
                'treatment_plan_item_id' => null,
                'created_by' => $actor->id,
            ]);

            AuditLog::record(
                action: $isAdminOverride ? 'visit_workspace_admin_edit' : 'visit_service_created',
                auditableType: 'VisitService',
                auditableId: $visitService->id,
                oldValues: null,
                newValues: [
                    'visit_id' => $visit->id,
                    'service_id' => $service->id,
                    'description' => $visitService->description,
                    'tooth_number' => $visitService->tooth_number,
                    'quantity' => $visitService->quantity,
                    'unit_price' => $visitService->unit_price,
                    'user_id' => $actor->id,
                    ...($isAdminOverride ? ['edit_reason' => trim((string) $editReason)] : []),
                ],
            );

            return $visitService->load('treatmentPlanItem');
        });
    }

    /**
     * Update quantity or tooth_number on an existing performed service (price is never editable by dentist).
     */
    public function updateService(Visit $visit, VisitService $visitService, User $actor, array $data): VisitService
    {
        abort_if($visitService->visit_id !== $visit->id, 404);
        $editReason = $data['edit_reason'] ?? null;
        $isAdminOverride = $this->assertCanEdit($visit, $actor, $editReason);

        if ($visitService->isBilled()) {
            throw new HttpException(409, 'This performed service has already been billed and cannot be modified.');
        }

        return DB::transaction(function () use ($visit, $visitService, $actor, $data, $isAdminOverride, $editReason) {
            $before = $visitService->only(['quantity', 'tooth_number']);
            $updates = [];
            if (array_key_exists('quantity', $data)) {
                $updates['quantity'] = max(1, (int) $data['quantity']);
            }
            if (array_key_exists('tooth_number', $data)) {
                $clean = trim((string) ($data['tooth_number'] ?? ''));
                $updates['tooth_number'] = $clean !== '' ? $clean : null;
            }

            $visitService->update($updates);

            AuditLog::record(
                action: $isAdminOverride ? 'visit_workspace_admin_edit' : 'visit_service_updated',
                auditableType: 'VisitService',
                auditableId: $visitService->id,
                oldValues: $before,
                newValues: [
                    ...$visitService->only(['quantity', 'tooth_number']),
                    'visit_id' => $visit->id,
                    'user_id' => $actor->id,
                    ...($isAdminOverride ? ['edit_reason' => trim((string) $editReason)] : []),
                ],
            );

            return $visitService->fresh('treatmentPlanItem');
        });
    }

    /**
     * Remove a performed service from a visit.
     * If linked to an unbilled treatment plan item, reverts the plan item to 'planned'
     * and clears treatment_plan_item_id before soft-deleting so the unique key stays reusable.
     */
    public function removeService(Visit $visit, VisitService $visitService, User $actor, ?string $editReason = null): void
    {
        abort_if($visitService->visit_id !== $visit->id, 404);
        $isAdminOverride = $this->assertCanEdit($visit, $actor, $editReason);

        if ($visitService->isBilled()) {
            throw new HttpException(409, 'This performed service has already been billed and cannot be removed.');
        }

        DB::transaction(function () use ($visit, $visitService, $actor, $isAdminOverride, $editReason) {
            $before = $visitService->only(['service_id', 'description', 'tooth_number', 'quantity', 'unit_price', 'treatment_plan_item_id']);
            $planItemId = $visitService->treatment_plan_item_id;

            if ($planItemId !== null) {
                $planItem = TreatmentPlanItem::with('treatmentPlan')->find($planItemId);
                if ($planItem && $planItem->billed_invoice_id === null && $planItem->status === 'completed') {
                    $planItem->update([
                        'status' => 'planned',
                        'completed_at' => null,
                        'visit_id' => null,
                    ]);
                    if ($planItem->treatmentPlan && $planItem->treatmentPlan->status === 'completed') {
                        $planItem->treatmentPlan->update(['status' => 'in_progress']);
                    }
                }
                // Release unique FK before soft delete so the item can be re-completed later
                $visitService->update(['treatment_plan_item_id' => null]);
            }

            $visitService->delete();

            AuditLog::record(
                action: $isAdminOverride ? 'visit_workspace_admin_edit' : 'visit_service_deleted',
                auditableType: 'VisitService',
                auditableId: $visitService->id,
                oldValues: $before,
                newValues: [
                    'visit_id' => $visit->id,
                    'deleted' => true,
                    'user_id' => $actor->id,
                    ...($isAdminOverride ? ['edit_reason' => trim((string) $editReason)] : []),
                ],
            );
        });
    }

    /**
     * Idempotently create (or return) the VisitService matching a completed TreatmentPlanItem.
     * Used by both TreatmentPlanController::completeItem() and POST /visits/{visit}/services/from-plan-item.
     */
    public function syncFromPlanItem(Visit $visit, TreatmentPlanItem $planItem, User $actor): ?VisitService
    {
        $existing = VisitService::where('treatment_plan_item_id', $planItem->id)->first();
        if ($existing) {
            return $existing->load('treatmentPlanItem');
        }

        $service = $planItem->service_id ? Service::find($planItem->service_id) : null;
        if (! $service) {
            // Fallback: only clinical services can become visit_services; if plan item has no service_id, find any matching service or skip
            return null;
        }

        if (($service->item_type ?? Service::TYPE_SERVICE) !== Service::TYPE_SERVICE) {
            throw new HttpException(422, 'Only clinical service plan items can be recorded as performed services.');
        }

        $price = (int) $planItem->unit_price > 0 ? (int) $planItem->unit_price : (int) $service->default_price;

        $visitService = VisitService::create([
            'visit_id' => $visit->id,
            'service_id' => $service->id,
            'description' => $planItem->description ?: $service->name,
            'tooth_number' => $planItem->tooth_number ?: null,
            'quantity' => max(1, (int) $planItem->quantity),
            'unit_price' => $price,
            'treatment_plan_item_id' => $planItem->id,
            'billed_invoice_id' => $planItem->billed_invoice_id,
            'created_by' => $actor->id,
        ]);

        AuditLog::record(
            action: 'visit_service_created',
            auditableType: 'VisitService',
            auditableId: $visitService->id,
            oldValues: null,
            newValues: [
                'visit_id' => $visit->id,
                'service_id' => $service->id,
                'treatment_plan_item_id' => $planItem->id,
                'description' => $visitService->description,
                'quantity' => $visitService->quantity,
                'unit_price' => $visitService->unit_price,
                'user_id' => $actor->id,
            ],
        );

        return $visitService->load('treatmentPlanItem');
    }

    /**
     * Remove any VisitService linked to a cancelled/uncompleted TreatmentPlanItem while visit is with_doctor.
     */
    public function removeForCancelledPlanItem(TreatmentPlanItem $planItem, User $actor): void
    {
        $visitService = VisitService::with('visit')
            ->where('treatment_plan_item_id', $planItem->id)
            ->first();

        if (! $visitService) {
            return;
        }

        if ($visitService->visit && $visitService->visit->status === Visit::STATUS_WITH_DOCTOR && ! $visitService->isBilled()) {
            $before = $visitService->only(['visit_id', 'service_id', 'description', 'quantity', 'unit_price', 'treatment_plan_item_id']);
            $visitService->update(['treatment_plan_item_id' => null]);
            $visitService->delete();

            AuditLog::record(
                action: 'visit_service_deleted',
                auditableType: 'VisitService',
                auditableId: $visitService->id,
                oldValues: $before,
                newValues: [
                    'reason' => 'Linked treatment plan item cancelled',
                    'user_id' => $actor->id,
                ],
            );
        }
    }

    /**
     * Soft case-insensitive word match between medicine name and patient's recorded allergies text.
     *
     * @return array{warning: bool, matched_term: ?string, message: ?string}
     */
    public function detectAllergyWarning(Patient $patient, string $medicineName): array
    {
        $allergiesText = trim((string) ($patient->medicalHistory?->allergies ?? ''));
        if ($allergiesText === '' || preg_match('/^(none|nil|n\/a|no known)$/i', $allergiesText)) {
            return ['warning' => false, 'matched_term' => null, 'message' => null];
        }

        preg_match_all('/[a-z]{3,}/i', strtolower($allergiesText), $allergyMatches);
        preg_match_all('/[a-z]{3,}/i', strtolower($medicineName), $medMatches);

        $stopWords = ['and', 'the', 'for', 'with', 'acid', 'oral', 'dental', 'rinse', 'gel', 'none'];
        $allergyWords = array_values(array_diff(array_unique($allergyMatches[0] ?? []), $stopWords));
        $medWords = array_values(array_diff(array_unique($medMatches[0] ?? []), $stopWords));

        foreach ($medWords as $word) {
            if (in_array($word, $allergyWords, true)) {
                return [
                    'warning' => true,
                    'matched_term' => $word,
                    'message' => sprintf(
                        'Allergy warning: patient medical history mentions "%s" (allergies: %s).',
                        $word,
                        $allergiesText
                    ),
                ];
            }
        }

        return ['warning' => false, 'matched_term' => null, 'message' => null];
    }

    /**
     * Update or create the prescription header notes for a visit.
     */
    public function upsertPrescriptionNotes(Visit $visit, User $actor, ?string $notes, ?string $editReason = null): Prescription
    {
        $isAdminOverride = $this->assertCanEdit($visit, $actor, $editReason);

        return DB::transaction(function () use ($visit, $actor, $notes, $isAdminOverride, $editReason) {
            $prescription = Prescription::firstOrCreate(
                ['visit_id' => $visit->id],
                [
                    'patient_id' => $visit->patient_id,
                    'dentist_id' => $visit->dentist_id,
                ]
            );

            $before = ['notes' => $prescription->notes];
            $clean = $notes !== null && trim($notes) !== '' ? trim($notes) : null;
            $prescription->update(['notes' => $clean]);

            AuditLog::record(
                action: $isAdminOverride ? 'visit_workspace_admin_edit' : 'prescription_updated',
                auditableType: 'Prescription',
                auditableId: $prescription->id,
                oldValues: $before,
                newValues: [
                    'visit_id' => $visit->id,
                    'notes' => $clean,
                    'user_id' => $actor->id,
                    ...($isAdminOverride ? ['edit_reason' => trim((string) $editReason)] : []),
                ],
            );

            return $prescription->fresh('items');
        });
    }

    /**
     * Add a medicine line to a visit's prescription.
     *
     * @return array{item: PrescriptionItem, prescription: Prescription, allergy_warning: bool, allergy_warning_message: ?string, out_of_stock_warning: bool}
     */
    public function addPrescriptionItem(Visit $visit, User $actor, array $data): array
    {
        $editReason = $data['edit_reason'] ?? null;
        $isAdminOverride = $this->assertCanEdit($visit, $actor, $editReason);

        $service = null;
        $outOfStockWarning = false;

        if (! empty($data['service_id'])) {
            $service = Service::query()->find($data['service_id']);
            if (! $service || ! $service->is_active || $service->item_type !== Service::TYPE_MEDICINE) {
                throw new HttpException(422, 'Choose an active medicine from the price list, or enter a free-text medicine.');
            }
            $outOfStockWarning = (bool) $service->out_of_stock;
            $medicineName = $service->name;
            $strength = $service->strength;
            $unit = $service->unit;
            $suppliedByClinic = array_key_exists('supplied_by_clinic', $data) && $data['supplied_by_clinic'] !== null
                ? (bool) $data['supplied_by_clinic']
                : ! $outOfStockWarning;
            $unitPrice = $suppliedByClinic ? (int) $service->default_price : 0;
        } else {
            $medicineName = trim((string) ($data['medicine_name'] ?? ''));
            if ($medicineName === '') {
                throw new HttpException(422, 'Enter a medicine name or select a medicine from the price list.');
            }
            $strength = isset($data['strength']) && trim((string) $data['strength']) !== '' ? trim((string) $data['strength']) : null;
            $unit = isset($data['unit']) && trim((string) $data['unit']) !== '' ? trim((string) $data['unit']) : null;
            // Free-text medicine is always bought externally: supplied_by_clinic forced false, price forced 0
            $suppliedByClinic = false;
            $unitPrice = 0;
        }

        $visit->loadMissing('patient.medicalHistory');
        $allergy = $this->detectAllergyWarning($visit->patient, $medicineName);

        return DB::transaction(function () use (
            $visit,
            $actor,
            $service,
            $medicineName,
            $strength,
            $unit,
            $data,
            $suppliedByClinic,
            $unitPrice,
            $outOfStockWarning,
            $allergy,
            $isAdminOverride,
            $editReason
        ) {
            $prescription = Prescription::firstOrCreate(
                ['visit_id' => $visit->id],
                [
                    'patient_id' => $visit->patient_id,
                    'dentist_id' => $visit->dentist_id,
                ]
            );

            $item = $prescription->items()->create([
                'service_id' => $service?->id,
                'medicine_name' => $medicineName,
                'strength' => $strength,
                'unit' => $unit,
                'dose' => trim((string) $data['dose']),
                'frequency' => trim((string) $data['frequency']),
                'duration_days' => isset($data['duration_days']) && $data['duration_days'] !== '' ? (int) $data['duration_days'] : null,
                'quantity' => max(1, (int) $data['quantity']),
                'instructions' => isset($data['instructions']) && trim((string) $data['instructions']) !== '' ? trim((string) $data['instructions']) : null,
                'supplied_by_clinic' => $suppliedByClinic,
                'unit_price' => $unitPrice,
            ]);

            AuditLog::record(
                action: $isAdminOverride ? 'visit_workspace_admin_edit' : 'prescription_item_created',
                auditableType: 'PrescriptionItem',
                auditableId: $item->id,
                oldValues: null,
                newValues: [
                    'visit_id' => $visit->id,
                    'prescription_id' => $prescription->id,
                    'service_id' => $item->service_id,
                    'medicine_name' => $item->medicine_name,
                    'dose' => $item->dose,
                    'frequency' => $item->frequency,
                    'quantity' => $item->quantity,
                    'supplied_by_clinic' => $item->supplied_by_clinic,
                    'unit_price' => $item->unit_price,
                    'user_id' => $actor->id,
                    ...($isAdminOverride ? ['edit_reason' => trim((string) $editReason)] : []),
                ],
            );

            if ($allergy['warning']) {
                AuditLog::record(
                    action: 'allergy_warning_acknowledged',
                    auditableType: 'PrescriptionItem',
                    auditableId: $item->id,
                    oldValues: null,
                    newValues: [
                        'visit_id' => $visit->id,
                        'patient_id' => $visit->patient_id,
                        'medicine_name' => $item->medicine_name,
                        'matched_term' => $allergy['matched_term'],
                        'allergies' => $visit->patient->medicalHistory?->allergies,
                        'acknowledged' => (bool) ($data['acknowledge_allergy'] ?? true),
                        'user_id' => $actor->id,
                    ],
                );
            }

            return [
                'item' => $item,
                'prescription' => $prescription->fresh('items'),
                'allergy_warning' => $allergy['warning'],
                'allergy_warning_message' => $allergy['message'],
                'out_of_stock_warning' => $outOfStockWarning,
            ];
        });
    }

    /**
     * Update an existing prescription item.
     */
    public function updatePrescriptionItem(Visit $visit, PrescriptionItem $item, User $actor, array $data): PrescriptionItem
    {
        $prescription = $visit->prescription;
        abort_if(! $prescription || $item->prescription_id !== $prescription->id, 404);

        $editReason = $data['edit_reason'] ?? null;
        $isAdminOverride = $this->assertCanEdit($visit, $actor, $editReason);

        if ($item->billed_invoice_id !== null) {
            throw new HttpException(409, 'This prescribed medicine has already been billed and cannot be modified.');
        }

        return DB::transaction(function () use ($visit, $item, $actor, $data, $isAdminOverride, $editReason) {
            $before = $item->only(['dose', 'frequency', 'duration_days', 'quantity', 'instructions', 'supplied_by_clinic', 'unit_price']);

            $updates = [];
            foreach (['dose', 'frequency'] as $field) {
                if (array_key_exists($field, $data)) {
                    $updates[$field] = trim((string) $data[$field]);
                }
            }
            if (array_key_exists('duration_days', $data)) {
                $updates['duration_days'] = $data['duration_days'] !== null && $data['duration_days'] !== ''
                    ? (int) $data['duration_days']
                    : null;
            }
            if (array_key_exists('quantity', $data)) {
                $updates['quantity'] = max(1, (int) $data['quantity']);
            }
            if (array_key_exists('instructions', $data)) {
                $clean = trim((string) ($data['instructions'] ?? ''));
                $updates['instructions'] = $clean !== '' ? $clean : null;
            }
            if (array_key_exists('supplied_by_clinic', $data)) {
                if ($item->service_id === null) {
                    $updates['supplied_by_clinic'] = false;
                    $updates['unit_price'] = 0;
                } else {
                    $supplied = (bool) $data['supplied_by_clinic'];
                    $updates['supplied_by_clinic'] = $supplied;
                    if (! $supplied) {
                        $updates['unit_price'] = 0;
                    } elseif ((int) $item->unit_price === 0) {
                        $updates['unit_price'] = (int) (Service::whereKey($item->service_id)->value('default_price') ?? 0);
                    }
                }
            }

            $item->update($updates);

            AuditLog::record(
                action: $isAdminOverride ? 'visit_workspace_admin_edit' : 'prescription_item_updated',
                auditableType: 'PrescriptionItem',
                auditableId: $item->id,
                oldValues: $before,
                newValues: [
                    ...$item->only(['dose', 'frequency', 'duration_days', 'quantity', 'instructions', 'supplied_by_clinic', 'unit_price']),
                    'visit_id' => $visit->id,
                    'user_id' => $actor->id,
                    ...($isAdminOverride ? ['edit_reason' => trim((string) $editReason)] : []),
                ],
            );

            return $item->fresh();
        });
    }

    /**
     * Delete a prescription item.
     */
    public function removePrescriptionItem(Visit $visit, PrescriptionItem $item, User $actor, ?string $editReason = null): void
    {
        $prescription = $visit->prescription;
        abort_if(! $prescription || $item->prescription_id !== $prescription->id, 404);

        $isAdminOverride = $this->assertCanEdit($visit, $actor, $editReason);

        if ($item->billed_invoice_id !== null) {
            throw new HttpException(409, 'This prescribed medicine has already been billed and cannot be removed.');
        }

        DB::transaction(function () use ($visit, $item, $actor, $isAdminOverride, $editReason) {
            $before = $item->only(['medicine_name', 'strength', 'unit', 'dose', 'frequency', 'quantity', 'supplied_by_clinic', 'unit_price']);
            $itemId = $item->id;
            $item->delete();

            AuditLog::record(
                action: $isAdminOverride ? 'visit_workspace_admin_edit' : 'prescription_item_deleted',
                auditableType: 'PrescriptionItem',
                auditableId: $itemId,
                oldValues: $before,
                newValues: [
                    'visit_id' => $visit->id,
                    'deleted' => true,
                    'user_id' => $actor->id,
                    ...($isAdminOverride ? ['edit_reason' => trim((string) $editReason)] : []),
                ],
            );
        });
    }
}
