<?php

namespace App\Services;

use App\Enums\Role;
use App\Events\WaiverRequested;
use App\Models\AuditLog;
use App\Models\Invoice;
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
    ) {}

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
     * Clear consultation fee via an active patient insurance policy whose provider covers consultation.
     * Receptionist & Admin only.
     */
    public function clearByInsurance(Visit $visit, int $patientInsuranceId, User $actor): Visit
    {
        if (! in_array($actor->role, [Role::Admin, Role::Receptionist], true)) {
            throw new HttpException(403, 'Only Receptionist or Admin can clear a consultation fee via insurance.');
        }

        return DB::transaction(function () use ($visit, $patientInsuranceId, $actor) {
            $lockedVisit = Visit::whereKey($visit->id)->lockForUpdate()->firstOrFail();

            if ($lockedVisit->status !== Visit::STATUS_AWAITING_CONSULTATION_FEE) {
                throw new HttpException(
                    409,
                    "Cannot clear consultation via insurance because visit status is '{$lockedVisit->status}'."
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

            $eligibility = $patientInsurance->eligibility();
            if (! $eligibility['eligible']) {
                throw new HttpException(422, $eligibility['message'] ?? 'This insurance policy is not eligible.');
            }

            if (! $patientInsurance->provider->covers_consultation) {
                throw new HttpException(
                    422,
                    "{$patientInsurance->provider->name} does not cover consultation fees."
                );
            }

            $invoice = Invoice::whereKey($lockedVisit->consultation_invoice_id)->lockForUpdate()->firstOrFail();
            $this->invoices->applyConsultationInsurance(
                $actor,
                $invoice,
                $patientInsurance->provider->name,
                $patientInsurance->provider->id,
                $patientInsurance->id
            );

            $lockedVisit->update([
                'consultation_cleared_via' => Visit::CLEARED_INSURANCE,
                'consultation_cleared_at' => now(),
                'consultation_cleared_by' => $actor->id,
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
                newValues: [
                    'via' => Visit::CLEARED_INSURANCE,
                    'patient_insurance_id' => $patientInsurance->id,
                    'provider_id' => $patientInsurance->provider->id,
                    'provider_name' => $patientInsurance->provider->name,
                    'member_number' => $patientInsurance->member_number,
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
                    'via' => Visit::CLEARED_INSURANCE,
                    'provider_name' => $patientInsurance->provider->name,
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
