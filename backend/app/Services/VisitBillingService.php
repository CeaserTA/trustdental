<?php

namespace App\Services;

use App\Enums\Role;
use App\Http\Resources\InvoiceResource;
use App\Models\AuditLog;
use App\Models\Invoice;
use App\Models\InvoiceInsurance;
use App\Models\PatientInsurance;
use App\Models\Payment;
use App\Models\PrescriptionItem;
use App\Models\Setting;
use App\Models\TreatmentPlanItem;
use App\Models\User;
use App\Models\Visit;
use App\Models\VisitService;
use App\Support\ClinicTime;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpKernel\Exception\HttpException;

class VisitBillingService
{
    public function __construct(
        private readonly InvoiceService $invoices,
        private readonly VisitStateMachine $stateMachine,
        private readonly ?CoverageCalculator $coverageCalculator = null,
        private readonly ?InsuranceVisitFormService $formService = null,
    ) {}

    private function coverage(): CoverageCalculator
    {
        return $this->coverageCalculator ?? app(CoverageCalculator::class);
    }

    private function forms(): InsuranceVisitFormService
    {
        return $this->formService ?? app(InsuranceVisitFormService::class);
    }

    /**
     * Build the Visit Bill payload (preview before issuing, or issued invoice afterward).
     * Never exposes diagnosis, chief complaint, treatment notes, or clinical data.
     */
    public function getBillPayload(Visit $visit, Request $request): array
    {
        $visit->load([
            'patient',
            'dentist',
            'consultationInvoice.items',
            'consultationInvoice.payments.receivedBy',
            'consultationInvoice.insuranceSnapshot',
            'treatmentInvoice.items',
            'treatmentInvoice.payments.receivedBy',
            'treatmentInvoice.patient',
            'treatmentInvoice.insuranceSnapshot',
            'visitServices.treatmentPlanItem',
            'prescription.items.handedOverBy',
            'prescription.items.notCollectedBy',
            'billingIssuedBy',
            'medicineReleasedEarlyBy',
            'insuranceCardSeenBy',
            'activeInsuranceVisitForm.generatedBy',
            'activeInsuranceVisitForm.signatureReceivedBy',
        ]);

        $settings = Setting::getAllAsClinicArray();
        $discountLimit = (int) ($settings['discount_approval_limit'] ?? 50000);
        $dueDays = (int) ($settings['invoice_due_days'] ?? 14);
        $defaultDueDate = ClinicTime::now()->addDays($dueDays)->toDateString();

        $consultationInv = $visit->consultationInvoice;
        $treatmentInv = $visit->treatmentInvoice;

        $isPreview = $visit->status === Visit::STATUS_READY_FOR_BILLING && $treatmentInv === null;
        $previewLines = $isPreview ? $this->collectBillablePreviewLines($visit) : [];

        $policyModels = PatientInsurance::query()
            ->with('provider')
            ->where('patient_id', $visit->patient_id)
            ->orderByDesc('is_active')
            ->orderBy('id')
            ->get();

        $patientInsurances = $policyModels
            ->map(function (PatientInsurance $pi) {
                $elig = $pi->eligibility();
                $defaultCopay = (int) ($pi->provider?->default_copay_percent ?? 0);
                $effectiveCopay = $pi->copay_percent_override !== null
                    ? (int) $pi->copay_percent_override
                    : $defaultCopay;

                return [
                    'id' => $pi->id,
                    'provider_id' => $pi->insurance_provider_id,
                    'provider_name' => $pi->provider?->name ?? 'Unknown insurer',
                    'member_number' => $pi->member_number,
                    'policy_number' => $pi->policy_number,
                    'scheme_name' => $pi->scheme_name,
                    'is_active' => (bool) $pi->is_active,
                    'provider_is_active' => (bool) ($pi->provider?->is_active ?? false),
                    'covers_consultation' => (bool) ($pi->provider?->covers_consultation ?? true),
                    'covers_medicines' => (bool) ($pi->provider?->covers_medicines ?? true),
                    'copay_percent_override' => $pi->copay_percent_override,
                    'provider_default_copay_percent' => $defaultCopay,
                    'effective_copay_percent' => $effectiveCopay,
                    'verification_status' => $pi->verification_status ?? PatientInsurance::VERIFICATION_UNVERIFIED,
                    'eligibility' => $elig,
                ];
            })
            ->values()
            ->all();

        $eligiblePolicies = collect($patientInsurances)
            ->filter(fn (array $p) => ! empty($p['eligibility']['eligible']))
            ->values();

        // Default selected policy: visit.patient_insurance_id (if eligible), else the single eligible policy, else null
        $selectedPolicyId = null;
        if ($visit->patient_insurance_id && $eligiblePolicies->contains('id', (int) $visit->patient_insurance_id)) {
            $selectedPolicyId = (int) $visit->patient_insurance_id;
        } elseif ($eligiblePolicies->count() === 1) {
            $selectedPolicyId = (int) $eligiblePolicies->first()['id'];
        }

        $coveragePreview = null;
        if ($isPreview) {
            $selectedModel = $selectedPolicyId
                ? $policyModels->firstWhere('id', $selectedPolicyId)
                : null;
            $coveragePreview = $selectedModel
                ? $this->coverage()->calculate($selectedModel, $previewLines, 0)
                : $this->coverage()->calculateSelfPay($previewLines, 0);
        }

        $fmt = fn ($dt) => $dt ? $dt->copy()->setTimezone(ClinicTime::ZONE)->toIso8601String() : null;

        $consultationPayload = null;
        $consSubtotal = 0;
        $consTotal = 0;
        $consPaid = 0;
        $consBalance = 0;
        if ($consultationInv) {
            $consSubtotal = (int) $consultationInv->subtotal;
            $consTotal = (int) $consultationInv->total;
            $consPaid = (int) $consultationInv->amount_paid;
            $consBalance = (int) $consultationInv->balance;

            $consultationPayload = [
                'id' => $consultationInv->id,
                'invoice_number' => $consultationInv->invoice_number,
                'invoice_type' => $consultationInv->invoice_type,
                'subtotal' => $consSubtotal,
                'discount_amount' => (int) $consultationInv->discount_amount,
                'insurance_amount' => (int) $consultationInv->insurance_amount,
                'insurance_provider_name' => $consultationInv->insurance_provider_name,
                'total' => $consTotal,
                'amount_paid' => $consPaid,
                'balance' => $consBalance,
                'status' => $consultationInv->status,
                'cleared_via' => $visit->consultation_cleared_via,
                'payments' => $consultationInv->payments->map(fn (Payment $p) => [
                    'id' => $p->id,
                    'receipt_number' => $p->receipt_number,
                    'amount' => (int) $p->amount,
                    'method' => $p->method,
                    'reference' => $p->reference,
                    'paid_at' => $fmt($p->paid_at),
                    'received_by_name' => $p->receivedBy?->name ?? '',
                ])->values()->all(),
            ];
        }

        $treatmentPayload = $treatmentInv ? (new InvoiceResource($treatmentInv))->resolve($request) : null;
        $treatSubtotal = $treatmentInv
            ? (int) $treatmentInv->subtotal
            : (int) collect($previewLines)->sum('line_total');
        $treatDiscount = $treatmentInv ? (int) $treatmentInv->discount_amount : 0;
        $treatInsurance = $treatmentInv
            ? (int) $treatmentInv->insurance_amount
            : (int) ($coveragePreview['insurer_total'] ?? 0);
        $treatTotal = $treatmentInv
            ? (int) $treatmentInv->total
            : (int) ($coveragePreview['patient_total'] ?? $treatSubtotal);
        $treatPaid = $treatmentInv ? (int) $treatmentInv->amount_paid : 0;
        $treatBalance = $treatmentInv ? (int) $treatmentInv->balance : $treatTotal;

        $clinicMedicines = $this->formatClinicMedicines($visit);
        $externalCount = $visit->prescription
            ? $visit->prescription->items->where('supplied_by_clinic', false)->count()
            : 0;

        $mode = $isPreview ? 'preview' : ($treatmentInv ? 'issued' : 'no_charge');

        return [
            'mode' => $mode,
            'visit' => [
                'id' => $visit->id,
                'patient_id' => $visit->patient_id,
                'patient_name' => $visit->patient?->full_name ?? '',
                'patient_number' => $visit->patient?->patient_number ?? '',
                'dentist_id' => $visit->dentist_id,
                'dentist_name' => $visit->dentist?->name ?? '',
                'status' => $visit->status,
                'source' => $visit->source,
                'checked_in_at' => $fmt($visit->checked_in_at),
                'sent_to_billing_at' => $fmt($visit->sent_to_billing_at),
                'billing_issued_at' => $fmt($visit->billing_issued_at),
                'billing_issued_by_name' => $visit->billingIssuedBy?->name,
                'completed_at' => $fmt($visit->completed_at),
                'returned_to_doctor_count' => (int) $visit->returned_to_doctor_count,
                'closed_with_balance' => (bool) $visit->closed_with_balance,
                'closed_with_balance_reason' => $visit->closed_with_balance_reason,
                'medicine_released_early' => $visit->medicine_released_early_by !== null,
                'medicine_released_early_by_name' => $visit->medicineReleasedEarlyBy?->name,
                'medicine_released_early_reason' => $visit->medicine_released_early_reason,
                'consultation_cleared_via' => $visit->consultation_cleared_via,
                'consultation_cleared_note' => $visit->consultation_cleared_note,
                'patient_insurance_id' => $visit->patient_insurance_id,
                'insurance_card_seen_at' => $fmt($visit->insurance_card_seen_at),
                'insurance_card_seen_by_name' => $visit->insuranceCardSeenBy?->name,
                'prescription_id' => $visit->prescription?->id,
            ],
            'preview_lines' => $previewLines,
            'coverage_preview' => $coveragePreview,
            'eligible_policies' => $eligiblePolicies->all(),
            'selected_policy_id' => $selectedPolicyId,
            'card_already_seen' => $visit->insurance_card_seen_at !== null && $visit->patient_insurance_id !== null,
            'consultation_invoice' => $consultationPayload,
            'treatment_invoice' => $treatmentPayload,
            'combined' => [
                'consultation_subtotal' => $consSubtotal,
                'consultation_total' => $consTotal,
                'consultation_paid' => $consPaid,
                'consultation_balance' => $consBalance,
                'treatment_subtotal' => $treatSubtotal,
                'treatment_discount' => $treatDiscount,
                'treatment_insurance' => $treatInsurance,
                'treatment_total' => $treatTotal,
                'treatment_paid' => $treatPaid,
                'treatment_balance' => $treatBalance,
                'combined_total' => $consTotal + $treatTotal,
                'combined_paid' => $consPaid + $treatPaid,
                'combined_balance' => $consBalance + $treatBalance,
            ],
            'patient_insurances' => $patientInsurances,
            'insurance_form' => $this->forms()->getFormSummary($visit),
            'discount_approval_limit' => $discountLimit,
            'invoice_due_days' => $dueDays,
            'default_due_date' => $defaultDueDate,
            'medicines' => $clinicMedicines,
            'external_medicines_count' => $externalCount,
        ];
    }

    /**
     * Preview coverage split for a visit's current billable lines without saving anything.
     *
     * @return array<string, mixed>
     */
    public function previewCoverage(Visit $visit, ?int $patientInsuranceId, int $discountAmount = 0): array
    {
        $visit->load([
            'visitServices.treatmentPlanItem',
            'prescription.items',
        ]);

        $lines = $this->collectBillablePreviewLines($visit);

        if ($patientInsuranceId === null) {
            return $this->coverage()->calculateSelfPay($lines, max(0, $discountAmount));
        }

        $policy = PatientInsurance::with('provider')
            ->where('id', $patientInsuranceId)
            ->where('patient_id', $visit->patient_id)
            ->first();

        if (! $policy) {
            throw new HttpException(422, 'The selected insurance record does not belong to this patient.');
        }

        return $this->coverage()->calculate($policy, $lines, max(0, $discountAmount));
    }

    /**
     * Issue the treatment bill for a visit in `ready_for_billing` inside ONE DB transaction with row locks.
     * Double-billing is impossible: a second call returns 409.
     *
     * @return array{visit: Visit, invoice: ?Invoice}
     */
    public function issueBill(Visit $visit, User $actor, array $data): array
    {
        $this->assertBillingDeskRole($actor);

        return DB::transaction(function () use ($visit, $actor, $data) {
            $lockedVisit = Visit::whereKey($visit->id)->lockForUpdate()->firstOrFail();

            $existingInvoice = Invoice::query()
                ->where('visit_id', $lockedVisit->id)
                ->where('invoice_type', Invoice::TYPE_TREATMENT)
                ->where('status', '!=', Invoice::STATUS_VOID)
                ->lockForUpdate()
                ->first();

            if ($existingInvoice) {
                throw new HttpException(
                    409,
                    sprintf('A treatment bill (%s) has already been issued for this visit.', $existingInvoice->invoice_number)
                );
            }

            if ($lockedVisit->status !== Visit::STATUS_READY_FOR_BILLING) {
                throw new HttpException(
                    409,
                    "Cannot issue a bill because the visit's current status is '{$lockedVisit->status}'."
                );
            }

            $visitServices = VisitService::query()
                ->with('treatmentPlanItem')
                ->where('visit_id', $lockedVisit->id)
                ->lockForUpdate()
                ->get();

            $alreadyBilledService = $visitServices->first(fn (VisitService $vs) => $vs->isBilled());
            if ($alreadyBilledService) {
                throw new HttpException(
                    409,
                    sprintf('Service "%s" has already been billed.', $alreadyBilledService->description)
                );
            }

            $clinicMeds = PrescriptionItem::query()
                ->whereHas('prescription', fn ($q) => $q->where('visit_id', $lockedVisit->id))
                ->where('supplied_by_clinic', true)
                ->lockForUpdate()
                ->get();

            $alreadyBilledMed = $clinicMeds->first(fn (PrescriptionItem $item) => $item->billed_invoice_id !== null);
            if ($alreadyBilledMed) {
                throw new HttpException(
                    409,
                    sprintf('Medicine "%s" has already been billed.', $alreadyBilledMed->medicine_name)
                );
            }

            $items = [];
            foreach ($visitServices as $vs) {
                $items[] = [
                    'service_id' => $vs->service_id,
                    'treatment_plan_item_id' => $vs->treatment_plan_item_id,
                    'description' => $vs->description,
                    'tooth_number' => $vs->tooth_number,
                    'quantity' => (int) $vs->quantity,
                    'unit_price' => (int) $vs->unit_price,
                ];
            }

            foreach ($clinicMeds as $med) {
                $desc = trim($med->medicine_name . ($med->strength ? ' ' . $med->strength : ''));
                $items[] = [
                    'service_id' => $med->service_id,
                    'treatment_plan_item_id' => null,
                    'description' => $desc,
                    'tooth_number' => null,
                    'quantity' => (int) $med->quantity,
                    'unit_price' => (int) $med->unit_price,
                ];
            }

            $hasPendingClinicMeds = $clinicMeds->contains(
                fn (PrescriptionItem $item) => ($item->collection_status ?? PrescriptionItem::COLLECTION_PENDING) === PrescriptionItem::COLLECTION_PENDING
            );

            // Case 1: No billable lines at all -> skip invoice creation, record note, advance status
            if (empty($items)) {
                $note = trim((string) ($data['no_charge_note'] ?? '')) ?: 'No billable services or clinic medicines recorded.';
                $lockedVisit->update([
                    'billing_issued_at' => now(),
                    'billing_issued_by' => $actor->id,
                ]);

                $nextStatus = $hasPendingClinicMeds
                    ? Visit::STATUS_AWAITING_MEDICINE
                    : Visit::STATUS_COMPLETED;

                $updatedVisit = $this->stateMachine->transition(
                    $lockedVisit,
                    $nextStatus,
                    $actor,
                    $note,
                    systemTransition: true
                );

                AuditLog::record(
                    action: 'visit_billed_no_charge',
                    auditableType: 'Visit',
                    auditableId: $lockedVisit->id,
                    newValues: [
                        'note' => $note,
                        'next_status' => $nextStatus,
                        'user_id' => $actor->id,
                    ],
                    isFinancial: true
                );

                return [
                    'visit' => $updatedVisit,
                    'invoice' => null,
                ];
            }

            // Case 2: Create treatment invoice via InvoiceService (reusing CoverageCalculator, math, numbering, and discount limit)
            $discountAmount = max(0, (int) ($data['discount_amount'] ?? 0));
            $discountReason = isset($data['discount_reason']) ? trim((string) $data['discount_reason']) : null;
            if ($discountAmount > 0 && ($discountReason === null || $discountReason === '')) {
                throw new HttpException(422, 'Enter a reason when applying a discount.');
            }

            $hasApplyFlag = array_key_exists('apply_insurance', $data);
            $applyInsurance = $hasApplyFlag ? (bool) $data['apply_insurance'] : false;
            $insuranceMode = isset($data['insurance_mode']) && $data['insurance_mode'] !== ''
                ? (string) $data['insurance_mode']
                : null;
            $manualReason = isset($data['manual_reason']) ? (trim((string) $data['manual_reason']) ?: null) : null;
            $selfPayReason = isset($data['self_pay_reason']) ? (trim((string) $data['self_pay_reason']) ?: null) : null;

            $insuranceAmount = max(0, (int) ($data['insurance_amount'] ?? 0));
            $insuranceProviderName = isset($data['insurance_provider_name'])
                ? trim((string) $data['insurance_provider_name']) ?: null
                : null;
            $insuranceProviderId = isset($data['insurance_provider_id']) && $data['insurance_provider_id'] !== ''
                ? (int) $data['insurance_provider_id']
                : null;
            $patientInsuranceId = isset($data['patient_insurance_id']) && $data['patient_insurance_id'] !== ''
                ? (int) $data['patient_insurance_id']
                : null;

            // Enforce manual insurer override permissions strictly on visit billing:
            // Only Admin (or Accountant, though billing desk is Receptionist/Admin) may pass arbitrary insurance_amount
            $isManualAttempt = $insuranceMode === InvoiceInsurance::MODE_MANUAL
                || (! $applyInsurance && $insuranceAmount > 0);

            if ($isManualAttempt) {
                if (! in_array($actor->role, [Role::Admin, Role::Accountant], true)) {
                    throw new HttpException(403, 'Only Admin or Accountant can manually adjust an insurer share.');
                }
                if ($manualReason === null || mb_strlen($manualReason) < 3) {
                    throw new HttpException(422, 'A reason (at least 3 characters) is required when adjusting the insurer share manually.');
                }
                $insuranceMode = InvoiceInsurance::MODE_MANUAL;
            } elseif ($applyInsurance) {
                // Default to the policy already attached to the visit if none explicitly sent
                if ($patientInsuranceId === null && $lockedVisit->patient_insurance_id) {
                    $patientInsuranceId = (int) $lockedVisit->patient_insurance_id;
                }
                if ($patientInsuranceId === null) {
                    throw new HttpException(422, 'Select an eligible patient insurance policy to apply insurance.');
                }
                $insuranceMode = InvoiceInsurance::MODE_COMPUTED;
            } else {
                // Check if Receptionist/Admin explicitly switched insurance off while patient has an eligible policy
                if ($hasApplyFlag && ! $applyInsurance) {
                    $hasEligiblePolicy = PatientInsurance::with('provider')
                        ->where('patient_id', $lockedVisit->patient_id)
                        ->where('is_active', true)
                        ->get()
                        ->contains(fn (PatientInsurance $pi) => $pi->eligibility()['eligible']);

                    if ($hasEligiblePolicy) {
                        if ($selfPayReason === null || mb_strlen($selfPayReason) < 3) {
                            throw new HttpException(422, 'Enter a reason (at least 3 characters) to bill an insured patient as self-pay.');
                        }

                        AuditLog::record(
                            action: 'visit_insurance_switched_off',
                            auditableType: 'Visit',
                            auditableId: $lockedVisit->id,
                            oldValues: ['patient_insurance_id' => $lockedVisit->patient_insurance_id],
                            newValues: [
                                'apply_insurance' => false,
                                'reason' => $selfPayReason,
                                'user_id' => $actor->id,
                            ],
                            isFinancial: true
                        );
                    }
                }
                $insuranceMode = null;
                $insuranceAmount = 0;
            }

            $invoice = $this->invoices->create($actor, [
                'patient_id' => $lockedVisit->patient_id,
                'visit_id' => $lockedVisit->id,
                'invoice_type' => Invoice::TYPE_TREATMENT,
                'due_date' => $data['due_date'] ?? null,
                'discount_amount' => $discountAmount,
                'discount_reason' => $discountReason,
                'apply_insurance' => $insuranceMode === InvoiceInsurance::MODE_COMPUTED,
                'insurance_mode' => $insuranceMode,
                'manual_reason' => $manualReason,
                'insurance_amount' => $insuranceAmount,
                'insurance_provider_name' => $insuranceProviderName,
                'insurance_provider_id' => $insuranceProviderId,
                'patient_insurance_id' => $patientInsuranceId,
                'strict_caps' => true,
                'items' => $items,
            ]);

            // Keep visit's chosen policy and card-seen confirmation in sync (don't overwrite an existing check for the same policy)
            if ($insuranceMode === InvoiceInsurance::MODE_COMPUTED && $patientInsuranceId !== null) {
                $policyChanged = (int) $lockedVisit->patient_insurance_id !== $patientInsuranceId;
                $updates = ['patient_insurance_id' => $patientInsuranceId];
                if ($policyChanged || $lockedVisit->insurance_card_seen_at === null) {
                    if (! empty($data['card_seen'])) {
                        $updates['insurance_card_seen_by'] = $actor->id;
                        $updates['insurance_card_seen_at'] = now();
                    }
                }
                $lockedVisit->update($updates);
            }

            if ($visitServices->isNotEmpty()) {
                VisitService::whereIn('id', $visitServices->pluck('id'))
                    ->update(['billed_invoice_id' => $invoice->id]);

                $linkedPlanIds = $visitServices->pluck('treatment_plan_item_id')->filter()->unique()->values();
                if ($linkedPlanIds->isNotEmpty()) {
                    TreatmentPlanItem::whereIn('id', $linkedPlanIds)
                        ->update(['billed_invoice_id' => $invoice->id]);
                }
            }

            if ($clinicMeds->isNotEmpty()) {
                PrescriptionItem::whereIn('id', $clinicMeds->pluck('id'))
                    ->update(['billed_invoice_id' => $invoice->id]);
            }

            $lockedVisit->update([
                'billing_issued_at' => now(),
                'billing_issued_by' => $actor->id,
            ]);

            if ((int) $invoice->balance > 0) {
                $nextStatus = Visit::STATUS_AWAITING_PAYMENT;
            } elseif ($hasPendingClinicMeds) {
                $nextStatus = Visit::STATUS_AWAITING_MEDICINE;
            } else {
                $nextStatus = Visit::STATUS_COMPLETED;
            }

            $updatedVisit = $this->stateMachine->transition(
                $lockedVisit,
                $nextStatus,
                $actor,
                null,
                systemTransition: true
            );

            AuditLog::record(
                action: 'visit_bill_issued',
                auditableType: 'Visit',
                auditableId: $lockedVisit->id,
                newValues: [
                    'invoice_id' => $invoice->id,
                    'invoice_number' => $invoice->invoice_number,
                    'subtotal' => (int) $invoice->subtotal,
                    'discount_amount' => (int) $invoice->discount_amount,
                    'insurance_amount' => (int) $invoice->insurance_amount,
                    'total' => (int) $invoice->total,
                    'balance' => (int) $invoice->balance,
                    'next_status' => $nextStatus,
                    'user_id' => $actor->id,
                ],
                isFinancial: true
            );

            return [
                'visit' => $updatedVisit,
                'invoice' => $invoice,
            ];
        });
    }

    /**
     * Return a visit from ready_for_billing back to with_doctor (Receptionist, Admin).
     * Blocked once a treatment invoice has been issued.
     */
    public function returnToDoctor(Visit $visit, User $actor, string $reason): Visit
    {
        $this->assertBillingDeskRole($actor);

        return DB::transaction(function () use ($visit, $actor, $reason) {
            $lockedVisit = Visit::whereKey($visit->id)->lockForUpdate()->firstOrFail();

            if ($lockedVisit->status !== Visit::STATUS_READY_FOR_BILLING) {
                throw new HttpException(
                    409,
                    "Cannot return visit to doctor because its current status is '{$lockedVisit->status}'."
                );
            }

            $hasIssuedInvoice = Invoice::query()
                ->where('visit_id', $lockedVisit->id)
                ->where('invoice_type', Invoice::TYPE_TREATMENT)
                ->where('status', '!=', Invoice::STATUS_VOID)
                ->exists();

            if ($hasIssuedInvoice) {
                throw new HttpException(
                    409,
                    'Cannot return this visit to the doctor after a treatment invoice has been issued. Void the invoice first.'
                );
            }

            $cleanReason = trim($reason);
            $newCount = ((int) $lockedVisit->returned_to_doctor_count) + 1;
            $lockedVisit->update(['returned_to_doctor_count' => $newCount]);

            $updated = $this->stateMachine->transition(
                $lockedVisit,
                Visit::STATUS_WITH_DOCTOR,
                $actor,
                $cleanReason
            );

            AuditLog::record(
                action: 'visit_returned_to_doctor',
                auditableType: 'Visit',
                auditableId: $lockedVisit->id,
                newValues: [
                    'reason' => $cleanReason,
                    'returned_to_doctor_count' => $newCount,
                    'user_id' => $actor->id,
                ]
            );

            return $updated;
        });
    }

    /**
     * Admin-only: close an awaiting_payment or awaiting_medicine visit with an unpaid balance.
     * Leaves the treatment invoice issued/partially_paid so it stays in outstanding balances.
     */
    public function closeWithBalance(Visit $visit, User $actor, string $reason): Visit
    {
        if ($actor->role !== Role::Admin) {
            throw new HttpException(403, 'Only an Admin can close a visit with an unpaid balance.');
        }

        return DB::transaction(function () use ($visit, $actor, $reason) {
            $lockedVisit = Visit::whereKey($visit->id)->lockForUpdate()->firstOrFail();

            if (! in_array($lockedVisit->status, [Visit::STATUS_AWAITING_PAYMENT, Visit::STATUS_AWAITING_MEDICINE], true)) {
                throw new HttpException(
                    409,
                    "Cannot close with balance because the visit's current status is '{$lockedVisit->status}'."
                );
            }

            $cleanReason = trim($reason);
            $treatmentInv = Invoice::query()
                ->where('visit_id', $lockedVisit->id)
                ->where('invoice_type', Invoice::TYPE_TREATMENT)
                ->where('status', '!=', Invoice::STATUS_VOID)
                ->first();

            $lockedVisit->update([
                'closed_with_balance' => true,
                'closed_with_balance_reason' => $cleanReason,
            ]);

            $updated = $this->stateMachine->transition(
                $lockedVisit,
                Visit::STATUS_COMPLETED,
                $actor,
                $cleanReason,
                systemTransition: true
            );

            AuditLog::record(
                action: 'visit_closed_with_balance',
                auditableType: 'Visit',
                auditableId: $lockedVisit->id,
                newValues: [
                    'reason' => $cleanReason,
                    'invoice_id' => $treatmentInv?->id,
                    'invoice_number' => $treatmentInv?->invoice_number,
                    'outstanding_balance' => $treatmentInv ? (int) $treatmentInv->balance : 0,
                    'user_id' => $actor->id,
                ],
                isFinancial: true
            );

            return $updated;
        });
    }

    /**
     * List clinic-supplied medicines for handover.
     */
    public function getMedicinesPayload(Visit $visit): array
    {
        $visit->load([
            'prescription.items.handedOverBy',
            'prescription.items.notCollectedBy',
            'medicineReleasedEarlyBy',
            'treatmentInvoice',
        ]);

        return [
            'visit_id' => $visit->id,
            'visit_status' => $visit->status,
            'prescription_id' => $visit->prescription?->id,
            'released_early' => $visit->medicine_released_early_by !== null,
            'released_early_by_name' => $visit->medicineReleasedEarlyBy?->name,
            'released_early_reason' => $visit->medicine_released_early_reason,
            'treatment_balance' => $visit->treatmentInvoice ? (int) $visit->treatmentInvoice->balance : 0,
            'items' => $this->formatClinicMedicines($visit),
        ];
    }

    /**
     * Hand over clinic-supplied prescription items (idempotent per item).
     * Allowed in `awaiting_medicine`, or in `awaiting_payment` ONLY when Admin released medicines early.
     */
    public function handOverMedicines(Visit $visit, User $actor, ?array $itemIds = null, bool $all = false): array
    {
        $this->assertBillingDeskRole($actor);

        return DB::transaction(function () use ($visit, $actor, $itemIds, $all) {
            $lockedVisit = Visit::whereKey($visit->id)->lockForUpdate()->firstOrFail();
            $this->assertCanHandleMedicines($lockedVisit);

            $clinicItems = PrescriptionItem::query()
                ->whereHas('prescription', fn ($q) => $q->where('visit_id', $lockedVisit->id))
                ->where('supplied_by_clinic', true)
                ->lockForUpdate()
                ->get();

            if ($clinicItems->isEmpty()) {
                throw new HttpException(422, 'This visit has no clinic-supplied medicines to hand over.');
            }

            if ($all) {
                $targets = $clinicItems->filter(
                    fn (PrescriptionItem $item) => ($item->collection_status ?? PrescriptionItem::COLLECTION_PENDING) === PrescriptionItem::COLLECTION_PENDING
                );
            } else {
                $wantedIds = collect($itemIds ?? [])->map(fn ($id) => (int) $id)->unique()->values();
                if ($wantedIds->isEmpty()) {
                    throw new HttpException(422, 'Select at least one medicine item or pass all=true.');
                }

                $targets = $clinicItems->whereIn('id', $wantedIds);
                if ($targets->count() !== $wantedIds->count()) {
                    throw new HttpException(422, 'One or more selected items are not clinic-supplied medicines on this visit.');
                }
            }

            $handedOverIds = [];
            $nowUtc = now();
            foreach ($targets as $item) {
                $status = $item->collection_status ?? PrescriptionItem::COLLECTION_PENDING;
                if ($status === PrescriptionItem::COLLECTION_HANDED_OVER) {
                    // Idempotent per item
                    continue;
                }
                if ($status === PrescriptionItem::COLLECTION_NOT_COLLECTED) {
                    if (! $all) {
                        throw new HttpException(409, "Medicine '{$item->medicine_name}' was already marked as not collected.");
                    }
                    continue;
                }

                $item->update([
                    'collection_status' => PrescriptionItem::COLLECTION_HANDED_OVER,
                    'handed_over_at' => $nowUtc,
                    'handed_over_by' => $actor->id,
                ]);
                $handedOverIds[] = $item->id;
            }

            if (! empty($handedOverIds)) {
                AuditLog::record(
                    action: 'medicines_handed_over',
                    auditableType: 'Visit',
                    auditableId: $lockedVisit->id,
                    newValues: [
                        'item_ids' => $handedOverIds,
                        'early_release' => $lockedVisit->status === Visit::STATUS_AWAITING_PAYMENT,
                        'user_id' => $actor->id,
                    ]
                );
            }

            $updatedVisit = $this->maybeAutoCompleteAfterMedicineHandling($lockedVisit, $actor);

            return [
                'visit' => $updatedVisit,
                'medicines' => $this->getMedicinesPayload($updatedVisit),
            ];
        });
    }

    /**
     * Mark a single clinic-supplied prescription item as not_collected (Receptionist, Admin).
     * Counts as handled; does NOT refund automatically.
     */
    public function markMedicineNotCollected(PrescriptionItem $item, User $actor, string $reason): array
    {
        $this->assertBillingDeskRole($actor);

        return DB::transaction(function () use ($item, $actor, $reason) {
            $lockedItem = PrescriptionItem::with('prescription')
                ->whereKey($item->id)
                ->lockForUpdate()
                ->firstOrFail();

            if (! $lockedItem->supplied_by_clinic) {
                throw new HttpException(422, 'External (buy-elsewhere) medicines are not dispensed by the clinic.');
            }

            $visitId = $lockedItem->prescription?->visit_id;
            if (! $visitId) {
                throw new HttpException(404, 'Linked visit not found for this prescription item.');
            }

            $lockedVisit = Visit::whereKey($visitId)->lockForUpdate()->firstOrFail();
            $this->assertCanHandleMedicines($lockedVisit);

            if ($lockedItem->collection_status === PrescriptionItem::COLLECTION_HANDED_OVER) {
                throw new HttpException(409, 'This medicine has already been handed over.');
            }

            $cleanReason = trim($reason);
            $lockedItem->update([
                'collection_status' => PrescriptionItem::COLLECTION_NOT_COLLECTED,
                'not_collected_reason' => $cleanReason,
                'not_collected_by' => $actor->id,
            ]);

            AuditLog::record(
                action: 'medicine_not_collected',
                auditableType: 'PrescriptionItem',
                auditableId: $lockedItem->id,
                newValues: [
                    'visit_id' => $lockedVisit->id,
                    'medicine_name' => $lockedItem->medicine_name,
                    'reason' => $cleanReason,
                    'user_id' => $actor->id,
                ]
            );

            $updatedVisit = $this->maybeAutoCompleteAfterMedicineHandling($lockedVisit, $actor);

            return [
                'visit' => $updatedVisit,
                'medicines' => $this->getMedicinesPayload($updatedVisit),
            ];
        });
    }

    /**
     * Admin-only: allow handing over clinic medicines while the visit is still awaiting_payment.
     */
    public function releaseMedicinesEarly(Visit $visit, User $actor, string $reason): Visit
    {
        if ($actor->role !== Role::Admin) {
            throw new HttpException(403, 'Only an Admin can release medicines before full payment.');
        }

        return DB::transaction(function () use ($visit, $actor, $reason) {
            $lockedVisit = Visit::whereKey($visit->id)->lockForUpdate()->firstOrFail();

            if ($lockedVisit->status !== Visit::STATUS_AWAITING_PAYMENT) {
                throw new HttpException(
                    409,
                    "Early medicine release is only available while awaiting payment (current status is '{$lockedVisit->status}')."
                );
            }

            $cleanReason = trim($reason);
            $lockedVisit->update([
                'medicine_released_early_by' => $actor->id,
                'medicine_released_early_reason' => $cleanReason,
            ]);

            AuditLog::record(
                action: 'medicines_released_early',
                auditableType: 'Visit',
                auditableId: $lockedVisit->id,
                newValues: [
                    'reason' => $cleanReason,
                    'user_id' => $actor->id,
                ],
                isFinancial: true
            );

            return $lockedVisit->fresh([
                'patient',
                'dentist',
                'appointment',
                'consultationInvoice',
                'treatmentInvoice',
                'medicineReleasedEarlyBy',
            ]);
        });
    }

    /**
     * Build non-clinical data for the Visit Statement PDF (A4 or 80mm narrow).
     * Never includes diagnosis, chief complaint, or treatment notes.
     */
    public function buildStatementData(Visit $visit): array
    {
        $visit->load([
            'patient',
            'dentist',
            'consultationInvoice.items',
            'consultationInvoice.payments.receivedBy',
            'consultationInvoice.insuranceSnapshot',
            'treatmentInvoice.items',
            'treatmentInvoice.payments.receivedBy',
            'treatmentInvoice.insuranceSnapshot',
        ]);

        $invoices = collect([$visit->consultationInvoice, $visit->treatmentInvoice])
            ->filter(fn (?Invoice $inv) => $inv !== null)
            ->unique('id')
            ->values();

        $allPayments = $invoices
            ->flatMap(fn (Invoice $inv) => $inv->payments->map(fn (Payment $p) => [
                'receipt_number' => $p->receipt_number,
                'invoice_number' => $inv->invoice_number,
                'paid_at' => $p->paid_at?->copy()->setTimezone(ClinicTime::ZONE)->format('d M Y, H:i') ?? '',
                'paid_at_ts' => $p->paid_at?->timestamp ?? 0,
                'method' => strtoupper(str_replace('_', ' ', (string) $p->method)),
                'reference' => $p->reference,
                'amount' => (int) $p->amount,
                'received_by' => $p->receivedBy?->name ?? '',
            ]))
            ->sortBy('paid_at_ts')
            ->values()
            ->all();

        $consInv = $visit->consultationInvoice;
        $treatInv = $visit->treatmentInvoice;

        $consActive = $consInv && $consInv->status !== Invoice::STATUS_VOID;
        $treatActive = $treatInv && $treatInv->status !== Invoice::STATUS_VOID;

        $totalSubtotal = ($consActive ? (int) $consInv->subtotal : 0) + ($treatActive ? (int) $treatInv->subtotal : 0);
        $totalDiscount = ($consActive ? (int) $consInv->discount_amount : 0) + ($treatActive ? (int) $treatInv->discount_amount : 0);
        $totalInsurance = ($consActive ? (int) $consInv->insurance_amount : 0) + ($treatActive ? (int) $treatInv->insurance_amount : 0);
        $totalPatientDue = ($consActive ? (int) $consInv->total : 0) + ($treatActive ? (int) $treatInv->total : 0);
        $totalPaid = ($consActive ? (int) $consInv->amount_paid : 0) + ($treatActive ? (int) $treatInv->amount_paid : 0);
        $finalBalance = ($consActive ? (int) $consInv->balance : 0) + ($treatActive ? (int) $treatInv->balance : 0);

        $primaryInsSnap = ($treatActive && $treatInv->insuranceSnapshot)
            ? $treatInv->insuranceSnapshot
            : (($consActive && $consInv->insuranceSnapshot) ? $consInv->insuranceSnapshot : null);

        $insuranceSummary = $totalInsurance > 0 ? [
            'provider_name' => $primaryInsSnap?->provider_name
                ?? ($treatActive ? $treatInv->insurance_provider_name : null)
                ?? ($consActive ? $consInv->insurance_provider_name : null)
                ?? 'Insurance',
            'member_number' => $primaryInsSnap?->member_number,
            'policy_number' => $primaryInsSnap?->policy_number,
            'copay_percent' => $primaryInsSnap?->copay_percent,
        ] : null;

        return [
            'visit' => $visit,
            'visit_date_kampala' => ($visit->checked_in_at ?? $visit->visited_at)?->copy()->setTimezone(ClinicTime::ZONE)->format('d M Y, H:i') ?? '',
            'printed_at_kampala' => ClinicTime::now()->format('d M Y, H:i'),
            'consultation_invoice' => $consInv,
            'treatment_invoice' => $treatInv,
            'insurance_summary' => $insuranceSummary,
            'payments' => $allPayments,
            'totals' => [
                'subtotal' => $totalSubtotal,
                'discount' => $totalDiscount,
                'insurance' => $totalInsurance,
                'patient_total' => $totalPatientDue,
                'amount_paid' => $totalPaid,
                'balance' => $finalBalance,
            ],
        ];
    }

    /**
     * Admin "Needs attention" panel data:
     * 1. Stale open visits (> 24h old and not in terminal status)
     * 2. Visits needing Admin review (paid-but-left)
     * 3. Visits closed with an unpaid balance
     */
    public function needsAttention(): array
    {
        $fmt = fn ($dt) => $dt ? $dt->copy()->setTimezone(ClinicTime::ZONE)->toIso8601String() : null;
        $cutoffUtc = now()->subDay();

        $staleOpen = Visit::query()
            ->with(['patient', 'dentist', 'treatmentInvoice'])
            ->whereNotIn('status', Visit::TERMINAL_STATUSES)
            ->where('checked_in_at', '<', $cutoffUtc)
            ->orderBy('checked_in_at')
            ->get()
            ->map(fn (Visit $v) => [
                'visit_id' => $v->id,
                'patient_id' => $v->patient_id,
                'patient_name' => $v->patient?->full_name ?? '',
                'patient_number' => $v->patient?->patient_number ?? '',
                'dentist_name' => $v->dentist?->name ?? '',
                'status' => $v->status,
                'checked_in_at' => $fmt($v->checked_in_at),
                'treatment_invoice_id' => $v->treatmentInvoice?->id,
                'treatment_balance' => $v->treatmentInvoice ? (int) $v->treatmentInvoice->balance : 0,
            ])
            ->values()
            ->all();

        $needingReview = Visit::query()
            ->with(['patient', 'dentist', 'consultationInvoice.payments'])
            ->where('needs_admin_review', true)
            ->orderByDesc('left_at')
            ->get()
            ->map(function (Visit $visit) use ($fmt) {
                $invoice = $visit->consultationInvoice;
                $positivePayment = $invoice?->payments
                    ?->filter(fn (Payment $p) => $p->amount > 0)
                    ->sortByDesc('paid_at')
                    ->first();

                return [
                    'visit_id' => $visit->id,
                    'patient_id' => $visit->patient_id,
                    'patient_name' => $visit->patient?->full_name ?? '',
                    'patient_number' => $visit->patient?->patient_number ?? '',
                    'dentist_name' => $visit->dentist?->name ?? '',
                    'date' => $fmt($visit->left_at ?? $visit->checked_in_at),
                    'invoice_id' => $invoice?->id,
                    'invoice_number' => $invoice?->invoice_number,
                    'invoice_status' => $invoice?->status,
                    'amount_paid' => $invoice ? (int) $invoice->amount_paid : 0,
                    'payment_id' => $positivePayment?->id,
                    'receipt_number' => $positivePayment?->receipt_number,
                    'review_note' => $visit->review_note,
                ];
            })
            ->values()
            ->all();

        $closedWithBalance = Visit::query()
            ->with(['patient', 'dentist', 'treatmentInvoice'])
            ->where('closed_with_balance', true)
            ->orderByDesc('completed_at')
            ->get()
            ->filter(fn (Visit $v) => $v->treatmentInvoice && (int) $v->treatmentInvoice->balance > 0)
            ->map(fn (Visit $v) => [
                'visit_id' => $v->id,
                'patient_id' => $v->patient_id,
                'patient_name' => $v->patient?->full_name ?? '',
                'patient_number' => $v->patient?->patient_number ?? '',
                'dentist_name' => $v->dentist?->name ?? '',
                'completed_at' => $fmt($v->completed_at),
                'invoice_id' => $v->treatmentInvoice?->id,
                'invoice_number' => $v->treatmentInvoice?->invoice_number,
                'balance' => $v->treatmentInvoice ? (int) $v->treatmentInvoice->balance : 0,
                'reason' => $v->closed_with_balance_reason,
            ])
            ->values()
            ->all();

        $unsignedForms = $this->forms()->listUnsignedForms();

        return [
            'stale_open' => $staleOpen,
            'needing_review' => $needingReview,
            'closed_with_balance' => $closedWithBalance,
            'unsigned_forms' => $unsignedForms,
            'total_count' => count($staleOpen) + count($needingReview) + count($closedWithBalance) + count($unsignedForms),
        ];
    }

    private function collectBillablePreviewLines(Visit $visit): array
    {
        $lines = [];
        foreach ($visit->visitServices as $vs) {
            $lines[] = [
                'kind' => 'service',
                'source_id' => $vs->id,
                'service_id' => $vs->service_id,
                'treatment_plan_item_id' => $vs->treatment_plan_item_id,
                'description' => $vs->description,
                'tooth_number' => $vs->tooth_number,
                'quantity' => (int) $vs->quantity,
                'unit_price' => (int) $vs->unit_price,
                'line_total' => $vs->lineTotal(),
            ];
        }

        if ($visit->prescription) {
            foreach ($visit->prescription->items->where('supplied_by_clinic', true) as $med) {
                $desc = trim($med->medicine_name . ($med->strength ? ' ' . $med->strength : ''));
                $lines[] = [
                    'kind' => 'medicine',
                    'source_id' => $med->id,
                    'service_id' => $med->service_id,
                    'treatment_plan_item_id' => null,
                    'description' => $desc,
                    'tooth_number' => null,
                    'quantity' => (int) $med->quantity,
                    'unit_price' => (int) $med->unit_price,
                    'line_total' => $med->lineTotal(),
                ];
            }
        }

        return $lines;
    }

    private function formatClinicMedicines(Visit $visit): array
    {
        if (! $visit->prescription) {
            return [];
        }

        $fmt = fn ($dt) => $dt ? $dt->copy()->setTimezone(ClinicTime::ZONE)->toIso8601String() : null;

        return $visit->prescription->items
            ->filter(fn (PrescriptionItem $item) => (bool) $item->supplied_by_clinic)
            ->map(fn (PrescriptionItem $item) => [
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
                'unit_price' => (int) $item->unit_price,
                'line_total' => $item->lineTotal(),
                'collection_status' => $item->collection_status ?? PrescriptionItem::COLLECTION_PENDING,
                'handed_over_at' => $fmt($item->handed_over_at),
                'handed_over_by_name' => $item->handedOverBy?->name,
                'not_collected_reason' => $item->not_collected_reason,
                'not_collected_by_name' => $item->notCollectedBy?->name,
            ])
            ->values()
            ->all();
    }

    private function assertBillingDeskRole(User $actor): void
    {
        if (! in_array($actor->role, [Role::Admin, Role::Receptionist], true)) {
            throw new HttpException(403, 'Only Receptionist or Admin can perform visit billing and medicine handover actions.');
        }
    }

    private function assertCanHandleMedicines(Visit $visit): void
    {
        if ($visit->status === Visit::STATUS_AWAITING_MEDICINE) {
            return;
        }

        if ($visit->status === Visit::STATUS_AWAITING_PAYMENT) {
            if ($visit->medicine_released_early_by !== null) {
                return;
            }

            throw new HttpException(409, 'The bill has not been paid.');
        }

        throw new HttpException(
            409,
            "Cannot hand over medicines because the visit's current status is '{$visit->status}'."
        );
    }

    private function maybeAutoCompleteAfterMedicineHandling(Visit $lockedVisit, User $actor): Visit
    {
        if ($lockedVisit->status !== Visit::STATUS_AWAITING_MEDICINE) {
            return $lockedVisit->fresh();
        }

        $stillPending = PrescriptionItem::query()
            ->whereHas('prescription', fn ($q) => $q->where('visit_id', $lockedVisit->id))
            ->where('supplied_by_clinic', true)
            ->where('collection_status', PrescriptionItem::COLLECTION_PENDING)
            ->exists();

        if ($stillPending) {
            return $lockedVisit->fresh();
        }

        $treatmentInv = Invoice::query()
            ->where('visit_id', $lockedVisit->id)
            ->where('invoice_type', Invoice::TYPE_TREATMENT)
            ->where('status', '!=', Invoice::STATUS_VOID)
            ->first();

        $balance = $treatmentInv ? (int) $treatmentInv->balance : 0;
        if ($balance > 0) {
            return $lockedVisit->fresh();
        }

        return $this->stateMachine->transition(
            $lockedVisit,
            Visit::STATUS_COMPLETED,
            $actor,
            null,
            systemTransition: true
        );
    }
}
