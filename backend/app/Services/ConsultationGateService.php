<?php

namespace App\Services;

use App\Enums\Role;
use App\Events\WaiverRequested;
use App\Models\AuditLog;
use App\Models\Invoice;
use App\Models\InvoiceItem;
use App\Models\PatientInsurance;
use App\Models\Payment;
use App\Models\Service;
use App\Models\Setting;
use App\Models\User;
use App\Models\Visit;
use App\Models\WaiverRequest;
use App\Support\ClinicTime;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpKernel\Exception\HttpException;

class ConsultationGateService
{
    public function __construct(
        private readonly InvoiceService $invoices,
        private readonly VisitStateMachine $stateMachine,
        private readonly ?CoverageCalculator $coverageCalculator = null,
    ) {}

    private function coverage(): CoverageCalculator
    {
        return $this->coverageCalculator ?? app(CoverageCalculator::class);
    }

    public function isRequired(): bool
    {
        return (bool) (Setting::getAllAsClinicArray()['consultation_fee_required'] ?? true);
    }

    public function resolveConsultationService(): Service
    {
        $settings = Setting::getAllAsClinicArray();
        $serviceId = $settings['consultation_service_id'] ?? null;

        $service = $serviceId
            ? Service::query()->find($serviceId)
            : Service::query()->where('code', 'CONS-01')->first();

        if (! $service || ! $service->is_active) {
            throw new HttpException(
                422,
                'No active consultation fee service is configured. Ask an Admin to configure it in Clinic Settings.'
            );
        }

        return $service;
    }

    /**
     * Look for a same-day (Africa/Kampala) left_without_being_seen visit for the same patient
     * whose consultation invoice was fully paid and has not yet been credited to another visit.
     */
    public function findSameDayCreditedVisit(int $patientId): ?Visit
    {
        $today = ClinicTime::today()['date'];
        [$startUtc, $endUtc] = ClinicTime::rangeBoundsUtc($today, $today);

        $alreadyCreditedIds = Visit::query()
            ->where('patient_id', $patientId)
            ->whereNotNull('credited_from_visit_id')
            ->pluck('credited_from_visit_id')
            ->all();

        $candidates = Visit::query()
            ->with('consultationInvoice')
            ->where('patient_id', $patientId)
            ->where('status', Visit::STATUS_LEFT_WITHOUT_BEING_SEEN)
            ->whereNotNull('consultation_invoice_id')
            ->whereBetween('checked_in_at', [$startUtc->toDateTimeString(), $endUtc->toDateTimeString()])
            ->when($alreadyCreditedIds !== [], fn ($q) => $q->whereNotIn('id', $alreadyCreditedIds))
            ->orderByDesc('checked_in_at')
            ->lockForUpdate()
            ->get();

        return $candidates->first(function (Visit $candidate) {
            $inv = $candidate->consultationInvoice;
            if (! $inv || $inv->status !== 'paid' || $inv->invoice_type !== Invoice::TYPE_CONSULTATION) {
                return false;
            }
            $netPaid = (int) Payment::where('invoice_id', $inv->id)->sum('amount');

            return $netPaid > 0 && $netPaid >= (int) $inv->total && (int) $inv->balance === 0;
        });
    }

    /**
     * Initialize consultation fee state for a newly created visit (inside the check-in / walk-in transaction).
     * - If setting is OFF -> waiting_for_doctor (consultation_required=false, cleared_via=not_required).
     * - If patient has a same-day paid left_without_being_seen visit -> reuse that invoice via 'credit',
     *   start in waiting_for_doctor, resolve earlier visit's admin review flag.
     * - Otherwise -> create consultation invoice atomically and start in awaiting_consultation_fee.
     */
    public function initializeForNewVisit(Visit $visit, User $actor): Visit
    {
        if (! $this->isRequired()) {
            $visit->update([
                'status' => Visit::STATUS_WAITING_FOR_DOCTOR,
                'consultation_required' => false,
                'consultation_cleared_via' => Visit::CLEARED_NOT_REQUIRED,
            ]);

            return $visit->fresh();
        }

        // Check for same-day returning patient credit
        $priorVisit = $this->findSameDayCreditedVisit($visit->patient_id);
        if ($priorVisit && $priorVisit->consultationInvoice) {
            $priorInvoice = $priorVisit->consultationInvoice;

            $visit->update([
                'status' => Visit::STATUS_WAITING_FOR_DOCTOR,
                'consultation_required' => true,
                'consultation_invoice_id' => $priorInvoice->id,
                'consultation_cleared_via' => Visit::CLEARED_CREDIT,
                'consultation_cleared_at' => now(),
                'consultation_cleared_by' => $actor->id,
                'credited_from_visit_id' => $priorVisit->id,
                'status_reason' => sprintf(
                    'Credited from earlier paid visit #%d (%s)',
                    $priorVisit->id,
                    $priorInvoice->invoice_number
                ),
            ]);

            $priorVisit->update([
                'needs_admin_review' => false,
                'review_resolved_at' => now(),
                'review_resolved_by' => $actor->id,
                'review_note' => trim(
                    ($priorVisit->review_note ? $priorVisit->review_note . ' ' : '')
                    . "Credited to returning visit #{$visit->id}."
                ),
            ]);

            AuditLog::record(
                action: 'consultation_cleared',
                auditableType: 'Visit',
                auditableId: $visit->id,
                newValues: [
                    'via' => Visit::CLEARED_CREDIT,
                    'credited_from_visit_id' => $priorVisit->id,
                    'invoice_id' => $priorInvoice->id,
                    'invoice_number' => $priorInvoice->invoice_number,
                    'amount' => (int) $priorInvoice->subtotal,
                    'user_id' => $actor->id,
                ],
                isFinancial: true
            );

            return $visit->fresh();
        }

        // Standard path: create consultation invoice in the SAME transaction
        $service = $this->resolveConsultationService();
        $invoice = $this->invoices->createConsultationInvoice($actor, $visit, $service);

        if ((int) $invoice->balance === 0) {
            $visit->update([
                'status' => Visit::STATUS_WAITING_FOR_DOCTOR,
                'consultation_required' => true,
                'consultation_invoice_id' => $invoice->id,
                'consultation_cleared_via' => Visit::CLEARED_PAYMENT,
                'consultation_cleared_at' => now(),
                'consultation_cleared_by' => $actor->id,
            ]);
        } else {
            $visit->update([
                'status' => Visit::STATUS_AWAITING_CONSULTATION_FEE,
                'consultation_required' => true,
                'consultation_invoice_id' => $invoice->id,
            ]);
        }

        return $visit->fresh();
    }

    /**
     * Preview the coverage split for a visit's consultation invoice without saving anything.
     *
     * @return array<string, mixed>
     */
    public function previewConsultationCoverage(Visit $visit, int $patientInsuranceId, User $actor): array
    {
        if (! in_array($actor->role, [Role::Admin, Role::Receptionist], true)) {
            throw new HttpException(403, 'Only Receptionist or Admin can preview consultation coverage.');
        }

        if (! $visit->consultation_invoice_id) {
            throw new HttpException(409, 'No consultation invoice is linked to this visit.');
        }

        $patientInsurance = PatientInsurance::with('provider')
            ->where('id', $patientInsuranceId)
            ->where('patient_id', $visit->patient_id)
            ->first();

        if (! $patientInsurance) {
            throw new HttpException(422, 'The selected insurance record does not belong to this patient.');
        }

        $invoice = Invoice::with('items')->findOrFail($visit->consultation_invoice_id);
        $lines = $invoice->items->map(fn ($item) => [
            'id' => $item->id,
            'service_id' => $item->service_id,
            'description' => $item->description,
            'quantity' => (int) $item->quantity,
            'unit_price' => (int) $item->unit_price,
            'kind' => 'consultation',
        ])->values()->all();

        $calc = $this->coverage()->calculate($patientInsurance, $lines, 0);
        $firstLine = $calc['lines'][0] ?? null;
        $covered = $firstLine && $firstLine['coverage_status'] === InvoiceItem::COVERAGE_COVERED;

        return array_merge($calc, [
            'consultation_covered' => $covered,
            'not_covered_message' => $covered
                ? null
                : 'Consultation is not covered by this insurer; the patient pays the full fee.',
        ]);
    }

    /**
     * Apply an eligible patient insurance policy to the consultation invoice (requires card_seen = true).
     * - If consultation is excluded by rule or provider setting -> 422.
     * - If patient co-pay is 0 -> clears immediately (cleared_via 'insurance', moves to waiting_for_doctor).
     * - If patient co-pay > 0 -> saves split & snapshot, sets visit policy/card_seen, keeps awaiting_consultation_fee.
     * Receptionist & Admin only.
     */
    public function clearByInsurance(Visit $visit, int $patientInsuranceId, User $actor, bool $cardSeen = false): Visit
    {
        if (! in_array($actor->role, [Role::Admin, Role::Receptionist], true)) {
            throw new HttpException(403, 'Only Receptionist or Admin can clear a consultation fee via insurance.');
        }

        if (! $cardSeen) {
            throw new HttpException(422, 'Please confirm that you have seen the patient\'s insurance card before applying insurance.');
        }

        return DB::transaction(function () use ($visit, $patientInsuranceId, $actor) {
            $lockedVisit = Visit::whereKey($visit->id)->lockForUpdate()->firstOrFail();

            if ($lockedVisit->status !== Visit::STATUS_AWAITING_CONSULTATION_FEE) {
                throw new HttpException(
                    409,
                    "Cannot apply consultation insurance because visit status is '{$lockedVisit->status}'."
                );
            }

            if (! $lockedVisit->consultation_invoice_id) {
                throw new HttpException(409, 'No consultation invoice is linked to this visit.');
            }

            $patientInsurance = PatientInsurance::with('provider')
                ->where('id', $patientInsuranceId)
                ->where('patient_id', $lockedVisit->patient_id)
                ->first();

            if (! $patientInsurance) {
                throw new HttpException(422, 'The selected insurance record does not belong to this patient.');
            }

            $invoice = Invoice::with('items')->whereKey($lockedVisit->consultation_invoice_id)->lockForUpdate()->firstOrFail();
            $oldInsuranceAmount = (int) $invoice->insurance_amount;
            $oldTotal = (int) $invoice->total;

            $lines = $invoice->items->map(fn ($item) => [
                'id' => $item->id,
                'service_id' => $item->service_id,
                'description' => $item->description,
                'quantity' => (int) $item->quantity,
                'unit_price' => (int) $item->unit_price,
                'kind' => 'consultation',
            ])->values()->all();

            $calc = $this->coverage()->calculate($patientInsurance, $lines, 0);
            $firstLine = $calc['lines'][0] ?? null;
            if (! $firstLine || $firstLine['coverage_status'] !== InvoiceItem::COVERAGE_COVERED) {
                throw new HttpException(
                    422,
                    'Consultation is not covered by this insurer; the patient pays the full fee.'
                );
            }

            $updatedInvoice = $this->invoices->applyConsultationInsuranceSplit($actor, $invoice, $patientInsurance, $calc);
            $insurerTotal = (int) $calc['insurer_total'];
            $patientCopay = (int) $calc['patient_total'];

            $lockedVisit->update([
                'patient_insurance_id' => $patientInsurance->id,
                'insurance_card_seen_by' => $actor->id,
                'insurance_card_seen_at' => now(),
            ]);

            if ($patientCopay === 0) {
                $lockedVisit->update([
                    'consultation_cleared_via' => Visit::CLEARED_INSURANCE,
                    'consultation_cleared_at' => now(),
                    'consultation_cleared_by' => $actor->id,
                    'consultation_cleared_note' => null,
                ]);

                $updated = $this->stateMachine->transition(
                    $lockedVisit,
                    Visit::STATUS_WAITING_FOR_DOCTOR,
                    $actor,
                    null,
                    systemTransition: true
                );

                WaiverRequest::where('visit_id', $lockedVisit->id)
                    ->where('status', WaiverRequest::STATUS_PENDING)
                    ->update([
                        'status' => WaiverRequest::STATUS_REJECTED,
                        'decided_by' => $actor->id,
                        'decided_at' => now(),
                        'decision_note' => 'Cleared via insurance (' . $patientInsurance->provider->name . ')',
                    ]);

                AuditLog::record(
                    action: 'insured_clearance',
                    auditableType: 'Visit',
                    auditableId: $lockedVisit->id,
                    oldValues: [
                        'insurance_amount' => $oldInsuranceAmount,
                        'patient_total' => $oldTotal,
                    ],
                    newValues: [
                        'via' => Visit::CLEARED_INSURANCE,
                        'patient_insurance_id' => $patientInsurance->id,
                        'provider_id' => $patientInsurance->provider->id,
                        'provider_name' => $patientInsurance->provider->name,
                        'member_number' => $patientInsurance->member_number,
                        'copay_percent' => (int) $calc['copay_percent'],
                        'invoice_id' => $updatedInvoice->id,
                        'invoice_number' => $updatedInvoice->invoice_number,
                        'amount' => $insurerTotal,
                        'insurer_amount' => $insurerTotal,
                        'patient_copay' => 0,
                        'card_seen' => true,
                        'user_id' => $actor->id,
                    ],
                    isFinancial: true
                );

                AuditLog::record(
                    action: 'consultation_cleared',
                    auditableType: 'Visit',
                    auditableId: $lockedVisit->id,
                    newValues: [
                        'via' => Visit::CLEARED_INSURANCE,
                        'provider_name' => $patientInsurance->provider->name,
                        'invoice_number' => $updatedInvoice->invoice_number,
                        'amount' => $insurerTotal,
                        'user_id' => $actor->id,
                    ],
                    isFinancial: true
                );

                return $updated;
            }

            // Co-pay > 0: keep visit in awaiting_consultation_fee until co-pay is paid
            AuditLog::record(
                action: 'consultation_insurance_applied',
                auditableType: 'Visit',
                auditableId: $lockedVisit->id,
                oldValues: [
                    'insurance_amount' => $oldInsuranceAmount,
                    'patient_total' => $oldTotal,
                ],
                newValues: [
                    'patient_insurance_id' => $patientInsurance->id,
                    'provider_id' => $patientInsurance->provider->id,
                    'provider_name' => $patientInsurance->provider->name,
                    'member_number' => $patientInsurance->member_number,
                    'copay_percent' => (int) $calc['copay_percent'],
                    'invoice_id' => $updatedInvoice->id,
                    'invoice_number' => $updatedInvoice->invoice_number,
                    'insurer_amount' => $insurerTotal,
                    'patient_copay' => $patientCopay,
                    'card_seen' => true,
                    'user_id' => $actor->id,
                ],
                isFinancial: true
            );

            return $lockedVisit->fresh([
                'patient',
                'dentist',
                'appointment',
                'consultationInvoice.insuranceSnapshot',
                'consultationClearedBy',
                'pendingWaiverRequest.requestedBy',
            ]);
        });
    }

    /**
     * Remove applied consultation insurance while the visit is still awaiting_consultation_fee
     * and has zero payments on the consultation invoice. Restores full patient fee and clears snapshot.
     */
    public function removeConsultationInsurance(Visit $visit, string $reason, User $actor): Visit
    {
        if (! in_array($actor->role, [Role::Admin, Role::Receptionist], true)) {
            throw new HttpException(403, 'Only Receptionist or Admin can remove consultation insurance.');
        }

        $cleanReason = trim($reason);
        if (mb_strlen($cleanReason) < 3) {
            throw new HttpException(422, 'A reason is required to remove insurance.');
        }

        return DB::transaction(function () use ($visit, $cleanReason, $actor) {
            $lockedVisit = Visit::whereKey($visit->id)->lockForUpdate()->firstOrFail();

            if ($lockedVisit->status !== Visit::STATUS_AWAITING_CONSULTATION_FEE) {
                throw new HttpException(
                    409,
                    "Cannot remove consultation insurance because visit status is '{$lockedVisit->status}'."
                );
            }

            if (! $lockedVisit->consultation_invoice_id) {
                throw new HttpException(409, 'No consultation invoice is linked to this visit.');
            }

            $invoice = Invoice::whereKey($lockedVisit->consultation_invoice_id)->lockForUpdate()->firstOrFail();
            if ((int) $invoice->insurance_amount <= 0) {
                throw new HttpException(409, 'No insurance is currently applied to this consultation invoice.');
            }

            $oldProviderName = $invoice->insurance_provider_name;
            $oldInsuranceAmount = (int) $invoice->insurance_amount;
            $oldPatientInsuranceId = $lockedVisit->patient_insurance_id;

            $this->invoices->revertConsultationInsurance($actor, $invoice);

            $lockedVisit->update([
                'patient_insurance_id' => null,
                'insurance_card_seen_by' => null,
                'insurance_card_seen_at' => null,
            ]);

            AuditLog::record(
                action: 'consultation_insurance_removed',
                auditableType: 'Visit',
                auditableId: $lockedVisit->id,
                oldValues: [
                    'patient_insurance_id' => $oldPatientInsuranceId,
                    'insurance_provider_name' => $oldProviderName,
                    'insurance_amount' => $oldInsuranceAmount,
                ],
                newValues: [
                    'insurance_amount' => 0,
                    'patient_total' => (int) $invoice->subtotal,
                    'invoice_id' => $invoice->id,
                    'invoice_number' => $invoice->invoice_number,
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
                'consultationClearedBy',
                'pendingWaiverRequest.requestedBy',
            ]);
        });
    }

    /**
     * Revert a mistaken consultation insurance clearance while the visit is still in `waiting_for_doctor`.
     * Receptionist & Admin only; reason required.
     */
    public function revertInsuranceClearance(Visit $visit, string $reason, User $actor): Visit
    {
        if (! in_array($actor->role, [Role::Admin, Role::Receptionist], true)) {
            throw new HttpException(403, 'Only Receptionist or Admin can revert a consultation insurance clearance.');
        }

        $cleanReason = trim($reason);
        if (mb_strlen($cleanReason) < 3) {
            throw new HttpException(422, 'A reason is required to revert insurance clearance.');
        }

        return DB::transaction(function () use ($visit, $cleanReason, $actor) {
            $lockedVisit = Visit::whereKey($visit->id)->lockForUpdate()->firstOrFail();

            if ($lockedVisit->status !== Visit::STATUS_WAITING_FOR_DOCTOR) {
                throw new HttpException(
                    409,
                    "Cannot revert insurance clearance because visit status is '{$lockedVisit->status}'."
                );
            }

            if ($lockedVisit->consultation_cleared_via !== Visit::CLEARED_INSURANCE) {
                throw new HttpException(
                    409,
                    'This visit was not cleared via insurance and cannot be reverted here.'
                );
            }

            if (! $lockedVisit->consultation_invoice_id) {
                throw new HttpException(409, 'No consultation invoice is linked to this visit.');
            }

            $invoice = Invoice::whereKey($lockedVisit->consultation_invoice_id)->lockForUpdate()->firstOrFail();
            $oldProviderName = $invoice->insurance_provider_name;
            $oldInsuranceAmount = (int) $invoice->insurance_amount;

            $this->invoices->revertConsultationInsurance($actor, $invoice);

            $lockedVisit->update([
                'consultation_cleared_via' => null,
                'consultation_cleared_at' => null,
                'consultation_cleared_by' => null,
                'consultation_cleared_note' => null,
                'patient_insurance_id' => null,
                'insurance_card_seen_by' => null,
                'insurance_card_seen_at' => null,
            ]);

            $updated = $this->stateMachine->transition(
                $lockedVisit,
                Visit::STATUS_AWAITING_CONSULTATION_FEE,
                $actor,
                'Insurance clearance reverted: ' . $cleanReason,
                systemTransition: true
            );

            AuditLog::record(
                action: 'consultation_clearance_reverted',
                auditableType: 'Visit',
                auditableId: $lockedVisit->id,
                oldValues: [
                    'consultation_cleared_via' => Visit::CLEARED_INSURANCE,
                    'insurance_provider_name' => $oldProviderName,
                    'insurance_amount' => $oldInsuranceAmount,
                ],
                newValues: [
                    'status' => Visit::STATUS_AWAITING_CONSULTATION_FEE,
                    'invoice_id' => $invoice->id,
                    'invoice_number' => $invoice->invoice_number,
                    'reason' => $cleanReason,
                    'user_id' => $actor->id,
                ],
                isFinancial: true
            );

            return $updated;
        });
    }

    /**
     * Waive consultation fee (Admin only). Voids consultation invoice and moves visit to waiting_for_doctor.
     */
    public function waive(
        Visit $visit,
        string $reason,
        User $actor,
        ?WaiverRequest $fromRequest = null,
        ?string $decisionNote = null
    ): Visit {
        if ($actor->role !== Role::Admin) {
            throw new HttpException(403, 'Only an Admin can waive a consultation fee.');
        }

        $cleanReason = trim($reason);
        if (mb_strlen($cleanReason) < 5) {
            throw new HttpException(422, 'Waiver reason must be at least 5 characters.');
        }

        return DB::transaction(function () use ($visit, $cleanReason, $actor, $fromRequest, $decisionNote) {
            $lockedVisit = Visit::whereKey($visit->id)->lockForUpdate()->firstOrFail();

            if ($lockedVisit->status !== Visit::STATUS_AWAITING_CONSULTATION_FEE) {
                throw new HttpException(
                    409,
                    "Cannot waive consultation fee because visit status is '{$lockedVisit->status}'."
                );
            }

            if (! $lockedVisit->consultation_invoice_id) {
                throw new HttpException(409, 'No consultation invoice is linked to this visit.');
            }

            $invoice = Invoice::whereKey($lockedVisit->consultation_invoice_id)->lockForUpdate()->firstOrFail();
            $netPaid = (int) Payment::where('invoice_id', $invoice->id)->sum('amount');
            if ($netPaid > 0 || (int) $invoice->amount_paid > 0) {
                throw new HttpException(
                    409,
                    'A payment has already been recorded on this consultation invoice. Reverse the payment first before waiving.'
                );
            }

            $this->invoices->voidInvoice($actor, $invoice, 'Waived by Admin: ' . $cleanReason);

            $lockedVisit->update([
                'consultation_cleared_via' => Visit::CLEARED_WAIVER,
                'consultation_cleared_at' => now(),
                'consultation_cleared_by' => $actor->id,
                'status_reason' => $cleanReason,
            ]);

            $updated = $this->stateMachine->transition(
                $lockedVisit,
                Visit::STATUS_WAITING_FOR_DOCTOR,
                $actor,
                $cleanReason,
                systemTransition: true
            );

            $cleanNote = $decisionNote !== null ? trim($decisionNote) : null;
            if ($fromRequest) {
                $fromRequest->update([
                    'status' => WaiverRequest::STATUS_APPROVED,
                    'decided_by' => $actor->id,
                    'decided_at' => now(),
                    'decision_note' => $cleanNote !== '' ? $cleanNote : null,
                ]);

                AuditLog::record(
                    action: 'waiver_approved',
                    auditableType: 'WaiverRequest',
                    auditableId: $fromRequest->id,
                    newValues: [
                        'visit_id' => $lockedVisit->id,
                        'reason' => $cleanReason,
                        'decision_note' => $cleanNote,
                        'amount' => (int) $invoice->subtotal,
                        'user_id' => $actor->id,
                    ],
                    isFinancial: true
                );
            } else {
                // If Admin waived directly while a pending waiver request existed, resolve it as approved
                WaiverRequest::where('visit_id', $lockedVisit->id)
                    ->where('status', WaiverRequest::STATUS_PENDING)
                    ->update([
                        'status' => WaiverRequest::STATUS_APPROVED,
                        'decided_by' => $actor->id,
                        'decided_at' => now(),
                        'decision_note' => 'Waived directly by Admin: ' . $cleanReason,
                    ]);
            }

            AuditLog::record(
                action: 'consultation_waived',
                auditableType: 'Visit',
                auditableId: $lockedVisit->id,
                newValues: [
                    'via' => Visit::CLEARED_WAIVER,
                    'reason' => $cleanReason,
                    'invoice_id' => $invoice->id,
                    'invoice_number' => $invoice->invoice_number,
                    'amount' => (int) $invoice->subtotal,
                    'user_id' => $actor->id,
                ],
                isFinancial: true
            );

            AuditLog::record(
                action: 'consultation_cleared',
                auditableType: 'Visit',
                auditableId: $lockedVisit->id,
                newValues: [
                    'via' => Visit::CLEARED_WAIVER,
                    'reason' => $cleanReason,
                    'invoice_number' => $invoice->invoice_number,
                    'amount' => (int) $invoice->subtotal,
                    'user_id' => $actor->id,
                ],
                isFinancial: true
            );

            return $updated;
        });
    }

    /**
     * Request an emergency waiver (Receptionist, Dentist, Admin).
     * Max one pending request per visit. Emits WaiverRequested event for future SMS alerts.
     */
    public function requestWaiver(Visit $visit, string $reason, User $actor): WaiverRequest
    {
        if (! in_array($actor->role, [Role::Admin, Role::Receptionist, Role::Dentist], true)) {
            throw new HttpException(403, 'You do not have permission to request an emergency waiver.');
        }

        $cleanReason = trim($reason);
        if (mb_strlen($cleanReason) < 3) {
            throw new HttpException(422, 'Please provide a reason for the emergency waiver request.');
        }

        $waiverRequest = DB::transaction(function () use ($visit, $cleanReason, $actor) {
            $lockedVisit = Visit::whereKey($visit->id)->lockForUpdate()->firstOrFail();

            if ($lockedVisit->status !== Visit::STATUS_AWAITING_CONSULTATION_FEE) {
                throw new HttpException(
                    409,
                    "Cannot request a waiver because visit status is '{$lockedVisit->status}'."
                );
            }

            $existingPending = WaiverRequest::query()
                ->where('visit_id', $lockedVisit->id)
                ->where('status', WaiverRequest::STATUS_PENDING)
                ->exists();

            if ($existingPending) {
                throw new HttpException(409, 'There is already a pending waiver request for this visit.');
            }

            $req = WaiverRequest::create([
                'visit_id' => $lockedVisit->id,
                'requested_by' => $actor->id,
                'reason' => $cleanReason,
                'status' => WaiverRequest::STATUS_PENDING,
            ]);

            $amount = $lockedVisit->consultationInvoice ? (int) $lockedVisit->consultationInvoice->subtotal : null;

            AuditLog::record(
                action: 'waiver_requested',
                auditableType: 'WaiverRequest',
                auditableId: $req->id,
                newValues: [
                    'visit_id' => $lockedVisit->id,
                    'reason' => $cleanReason,
                    'amount' => $amount,
                    'user_id' => $actor->id,
                ],
                isFinancial: true
            );

            return $req->load(['visit.patient', 'visit.dentist', 'visit.consultationInvoice', 'requestedBy', 'decidedBy']);
        });

        // Single event dispatch hook so the future SMS phase can notify Admins.
        event(new WaiverRequested($waiverRequest));

        return $waiverRequest;
    }

    /**
     * Approve a pending emergency waiver request (Admin only).
     *
     * @return array{waiver_request: WaiverRequest, visit: Visit}
     */
    public function approveWaiverRequest(WaiverRequest $waiverRequest, ?string $decisionNote, User $actor): array
    {
        if ($actor->role !== Role::Admin) {
            throw new HttpException(403, 'Only an Admin can approve waiver requests.');
        }

        return DB::transaction(function () use ($waiverRequest, $decisionNote, $actor) {
            $locked = WaiverRequest::whereKey($waiverRequest->id)->lockForUpdate()->firstOrFail();

            if ($locked->status !== WaiverRequest::STATUS_PENDING) {
                throw new HttpException(409, "This waiver request has already been {$locked->status}.");
            }

            // Ensure reason passes >=5 char waiver requirement (pad with context only if legacy short reason)
            $effectiveReason = mb_strlen(trim($locked->reason)) >= 5
                ? trim($locked->reason)
                : trim($locked->reason) . ' (emergency waiver)';

            $visit = $this->waive($locked->visit, $effectiveReason, $actor, $locked, $decisionNote);

            return [
                'waiver_request' => $locked->fresh([
                    'visit.patient',
                    'visit.dentist',
                    'visit.consultationInvoice',
                    'requestedBy',
                    'decidedBy',
                ]),
                'visit' => $visit,
            ];
        });
    }

    /**
     * Reject a pending emergency waiver request (Admin only; note required).
     * Leaves the visit in awaiting_consultation_fee.
     */
    public function rejectWaiverRequest(WaiverRequest $waiverRequest, string $decisionNote, User $actor): WaiverRequest
    {
        if ($actor->role !== Role::Admin) {
            throw new HttpException(403, 'Only an Admin can reject waiver requests.');
        }

        $cleanNote = trim($decisionNote);
        if ($cleanNote === '') {
            throw new HttpException(422, 'A decision note is required when rejecting a waiver request.');
        }

        return DB::transaction(function () use ($waiverRequest, $cleanNote, $actor) {
            $locked = WaiverRequest::whereKey($waiverRequest->id)->lockForUpdate()->firstOrFail();

            if ($locked->status !== WaiverRequest::STATUS_PENDING) {
                throw new HttpException(409, "This waiver request has already been {$locked->status}.");
            }

            $locked->update([
                'status' => WaiverRequest::STATUS_REJECTED,
                'decided_by' => $actor->id,
                'decided_at' => now(),
                'decision_note' => $cleanNote,
            ]);

            AuditLog::record(
                action: 'waiver_rejected',
                auditableType: 'WaiverRequest',
                auditableId: $locked->id,
                newValues: [
                    'visit_id' => $locked->visit_id,
                    'decision_note' => $cleanNote,
                    'user_id' => $actor->id,
                ],
                isFinancial: true
            );

            return $locked->fresh([
                'visit.patient',
                'visit.dentist',
                'visit.consultationInvoice',
                'requestedBy',
                'decidedBy',
            ]);
        });
    }

    /**
     * Resolve a paid-but-left visit flagged for Admin review.
     */
    public function resolveAdminReview(Visit $visit, string $note, User $actor): Visit
    {
        if ($actor->role !== Role::Admin) {
            throw new HttpException(403, 'Only an Admin can resolve review items.');
        }

        $cleanNote = trim($note);
        if (mb_strlen($cleanNote) < 3) {
            throw new HttpException(422, 'Please provide a resolution note (at least 3 characters).');
        }

        return DB::transaction(function () use ($visit, $cleanNote, $actor) {
            $locked = Visit::whereKey($visit->id)->lockForUpdate()->firstOrFail();

            if (! $locked->needs_admin_review) {
                throw new HttpException(409, 'This visit does not need Admin review.');
            }

            $combinedNote = trim(($locked->review_note ? $locked->review_note . ' | ' : '') . 'Resolved: ' . $cleanNote);

            $locked->update([
                'needs_admin_review' => false,
                'review_note' => $combinedNote,
                'review_resolved_at' => now(),
                'review_resolved_by' => $actor->id,
            ]);

            AuditLog::record(
                action: 'visit_review_resolved',
                auditableType: 'Visit',
                auditableId: $locked->id,
                newValues: [
                    'resolution_note' => $cleanNote,
                    'user_id' => $actor->id,
                ],
                isFinancial: true
            );

            return $locked->fresh([
                'patient',
                'dentist',
                'appointment',
                'consultationInvoice.payments',
                'consultationClearedBy',
                'pendingWaiverRequest.requestedBy',
            ]);
        });
    }
}
