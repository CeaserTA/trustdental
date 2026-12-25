<?php

namespace App\Services;

use App\Enums\Role;
use App\Models\AuditLog;
use App\Models\InsuranceProvider;
use App\Models\Invoice;
use App\Models\PatientInsurance;
use App\Models\Payment;
use App\Models\PrescriptionItem;
use App\Models\Service;
use App\Models\Setting;
use App\Models\TreatmentPlanItem;
use App\Models\User;
use App\Models\Visit;
use App\Models\VisitService;
use App\Models\WaiverRequest;
use App\Support\ClinicTime;
use Carbon\Carbon;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpKernel\Exception\HttpException;

class InvoiceService
{
    public function __construct(
        private readonly SequenceService $sequences,
        private readonly ?VisitStateMachine $visitStateMachine = null,
    ) {}

    private function stateMachine(): VisitStateMachine
    {
        return $this->visitStateMachine ?? app(VisitStateMachine::class);
    }

    /**
     * Create an invoice in whole UGX shillings inside a DB transaction.
     * - Blocks double-billing of any treatment_plan_item_id with 409 Conflict.
     * - Blocks discounts on consultation invoices with 422 (for every role).
     * - Blocks manual invoicing of the consultation service when the patient already
     *   has an open visit with a consultation invoice (409 naming that invoice).
     * - Enforces discount_approval_limit for non-Admin/Accountant users.
     */
    public function create(User $actor, array $data): Invoice
    {
        $invoiceType = (string) ($data['invoice_type'] ?? Invoice::TYPE_GENERAL);
        $discountAmount = max(0, (int) ($data['discount_amount'] ?? 0));
        $insuranceAmount = max(0, (int) ($data['insurance_amount'] ?? 0));

        if ($invoiceType === Invoice::TYPE_CONSULTATION && $discountAmount > 0) {
            throw new HttpException(
                422,
                'Discounts cannot be applied to consultation invoices. Use an Admin waiver instead.'
            );
        }

        if ($invoiceType === Invoice::TYPE_TREATMENT && empty($data['visit_id'])) {
            throw new HttpException(422, 'A treatment invoice must be linked to a visit.');
        }

        // Resolve optional insurance_provider_id / patient_insurance_id and validate when insurance_amount > 0
        $insuranceProviderId = isset($data['insurance_provider_id']) && $data['insurance_provider_id'] !== ''
            ? (int) $data['insurance_provider_id']
            : null;
        $patientInsuranceId = isset($data['patient_insurance_id']) && $data['patient_insurance_id'] !== ''
            ? (int) $data['patient_insurance_id']
            : null;
        $insuranceProviderName = isset($data['insurance_provider_name'])
            ? (trim((string) $data['insurance_provider_name']) ?: null)
            : null;

        if ($patientInsuranceId !== null) {
            $pi = PatientInsurance::with('provider')->find($patientInsuranceId);
            if (! $pi || (int) $pi->patient_id !== (int) $data['patient_id']) {
                throw new HttpException(422, 'The selected patient insurance policy does not belong to this patient.');
            }
            $insuranceProviderId ??= (int) $pi->insurance_provider_id;
            $insuranceProviderName ??= $pi->provider?->name;
        }

        if ($insuranceProviderId !== null && $insuranceProviderName === null) {
            $prov = InsuranceProvider::find($insuranceProviderId);
            if (! $prov) {
                throw new HttpException(422, 'Selected insurance provider was not found.');
            }
            $insuranceProviderName = $prov->name;
        }

        if ($insuranceAmount > 0 && $insuranceProviderId === null && $insuranceProviderName === null) {
            throw new HttpException(
                422,
                'Select an insurance provider or enter an insurer name when applying an insurance amount.'
            );
        }

        $clinicSettings = Setting::getAllAsClinicArray();

        // Enforce discount approval limit for Receptionist
        $approvalLimit = (int) ($clinicSettings['discount_approval_limit'] ?? 50000);
        if ($discountAmount > $approvalLimit && ! in_array($actor->role, [Role::Admin, Role::Accountant], true)) {
            throw new HttpException(422, sprintf(
                'Discounts above UGX %s require Admin or Accountant approval.',
                number_format($approvalLimit)
            ));
        }

        // Guard: manual invoice creation cannot include the consultation service line
        // when the patient already has an open visit with a non-void consultation invoice.
        $consultationServiceId = $clinicSettings['consultation_service_id'] ?? null;
        if ($invoiceType !== Invoice::TYPE_CONSULTATION && $consultationServiceId !== null) {
            $includesConsultation = collect($data['items'] ?? [])
                ->contains(fn ($line) => isset($line['service_id']) && (int) $line['service_id'] === (int) $consultationServiceId);

            if ($includesConsultation) {
                $existingOpenVisit = Visit::query()
                    ->with('consultationInvoice')
                    ->where('patient_id', (int) $data['patient_id'])
                    ->whereNotIn('status', Visit::TERMINAL_STATUSES)
                    ->whereNotNull('consultation_invoice_id')
                    ->whereHas('consultationInvoice', fn ($q) => $q->whereNotIn('status', [Invoice::STATUS_VOID, Invoice::STATUS_ABANDONED]))
                    ->first();

                if ($existingOpenVisit?->consultationInvoice) {
                    throw new HttpException(409, sprintf(
                        'This patient already has consultation invoice %s for an open visit.',
                        $existingOpenVisit->consultationInvoice->invoice_number
                    ));
                }
            }
        }

        return DB::transaction(function () use ($actor, $data, $invoiceType, $discountAmount, $insuranceAmount, $insuranceProviderId, $patientInsuranceId, $insuranceProviderName, $clinicSettings) {
            $planItemIds = collect($data['items'])
                ->pluck('treatment_plan_item_id')
                ->filter()
                ->map(fn ($id) => (int) $id)
                ->unique()
                ->values();

            $lockedPlanItems = collect();
            if ($planItemIds->isNotEmpty()) {
                $lockedPlanItems = TreatmentPlanItem::whereIn('id', $planItemIds)
                    ->lockForUpdate()
                    ->get();

                $alreadyBilled = $lockedPlanItems->first(fn ($item) => $item->billed_invoice_id !== null);
                if ($alreadyBilled) {
                    throw new HttpException(409, sprintf(
                        'Treatment plan item "%s" has already been billed on invoice #%d.',
                        $alreadyBilled->description,
                        $alreadyBilled->billed_invoice_id
                    ));
                }

                // Manual invoice path must not bill lines belonging to a visit that is ready_for_billing or beyond
                if ($invoiceType !== Invoice::TYPE_TREATMENT) {
                    $inFlightVisitStatuses = [
                        Visit::STATUS_READY_FOR_BILLING,
                        Visit::STATUS_AWAITING_PAYMENT,
                        Visit::STATUS_AWAITING_MEDICINE,
                        Visit::STATUS_COMPLETED,
                    ];

                    $hasInFlightVisitService = VisitService::query()
                        ->whereIn('treatment_plan_item_id', $planItemIds)
                        ->whereHas('visit', fn ($q) => $q->whereIn('status', $inFlightVisitStatuses))
                        ->exists();

                    $linkedVisitIds = $lockedPlanItems->pluck('visit_id')->filter()->unique()->values();
                    $hasInFlightPlanVisit = $linkedVisitIds->isNotEmpty() && Visit::query()
                        ->whereIn('id', $linkedVisitIds)
                        ->whereIn('status', [
                            Visit::STATUS_READY_FOR_BILLING,
                            Visit::STATUS_AWAITING_PAYMENT,
                            Visit::STATUS_AWAITING_MEDICINE,
                        ])
                        ->where(function ($q) {
                            $q->whereHas('visitServices')
                                ->orWhereHas('prescription.items', fn ($pq) => $pq->where('supplied_by_clinic', true));
                        })
                        ->exists();

                    if ($hasInFlightVisitService || $hasInFlightPlanVisit) {
                        throw new HttpException(409, 'Bill this through the visit.');
                    }
                }
            }

            if ($invoiceType !== Invoice::TYPE_TREATMENT && ! empty($data['visit_id'])) {
                $manualVisit = Visit::find((int) $data['visit_id']);
                if ($manualVisit && in_array($manualVisit->status, [
                    Visit::STATUS_READY_FOR_BILLING,
                    Visit::STATUS_AWAITING_PAYMENT,
                    Visit::STATUS_AWAITING_MEDICINE,
                ], true)) {
                    $hasVisitLines = $manualVisit->visitServices()->exists()
                        || PrescriptionItem::whereHas('prescription', fn ($q) => $q->where('visit_id', $manualVisit->id))
                            ->where('supplied_by_clinic', true)
                            ->exists();
                    if ($hasVisitLines) {
                        throw new HttpException(409, 'Bill this through the visit.');
                    }
                }
            }

            $subtotal = 0;
            $preparedLines = [];
            foreach ($data['items'] as $line) {
                $qty = max(1, (int) $line['quantity']);
                $unit = max(0, (int) $line['unit_price']);
                $lineTotal = $qty * $unit;
                $subtotal += $lineTotal;

                $preparedLines[] = [
                    'service_id' => $line['service_id'] ?? null,
                    'treatment_plan_item_id' => $line['treatment_plan_item_id'] ?? null,
                    'description' => $line['description'],
                    'tooth_number' => $line['tooth_number'] ?? null,
                    'quantity' => $qty,
                    'unit_price' => $unit,
                    'line_total' => $lineTotal,
                ];
            }

            if (! empty($data['strict_caps'])) {
                if ($discountAmount > $subtotal) {
                    throw new HttpException(422, 'Discount cannot exceed the subtotal.');
                }
                if ($insuranceAmount > ($subtotal - $discountAmount)) {
                    throw new HttpException(422, 'Insurance amount cannot exceed the remaining amount after discount.');
                }
            }

            $cappedDiscount = min($discountAmount, $subtotal);
            $afterDiscount = max(0, $subtotal - $cappedDiscount);
            $cappedInsurance = min($insuranceAmount, $afterDiscount);
            $patientTotal = max(0, $afterDiscount - $cappedInsurance);

            $dueDays = (int) ($clinicSettings['invoice_due_days'] ?? 14);
            $dueDate = ! empty($data['due_date'])
                ? $data['due_date']
                : ClinicTime::now()->addDays($dueDays)->toDateString();

            $invoice = Invoice::create([
                'invoice_number' => $this->sequences->next('invoice', 'INV-', 6, 1),
                'patient_id' => (int) $data['patient_id'],
                'visit_id' => $data['visit_id'] ?? null,
                'invoice_type' => $invoiceType,
                'issued_at' => now(),
                'due_date' => $dueDate,
                'subtotal' => $subtotal,
                'discount_amount' => $cappedDiscount,
                'discount_reason' => $data['discount_reason'] ?? null,
                'insurance_amount' => $cappedInsurance,
                'insurance_provider_name' => $cappedInsurance > 0 ? $insuranceProviderName : null,
                'insurance_provider_id' => $cappedInsurance > 0 ? $insuranceProviderId : null,
                'patient_insurance_id' => $cappedInsurance > 0 ? $patientInsuranceId : null,
                'total' => $patientTotal,
                'amount_paid' => 0,
                'balance' => $patientTotal,
                'status' => $patientTotal === 0 ? 'paid' : 'issued',
                'created_by' => $actor->id,
            ]);

            $invoice->items()->createMany($preparedLines);

            if ($lockedPlanItems->isNotEmpty()) {
                TreatmentPlanItem::whereIn('id', $lockedPlanItems->pluck('id'))
                    ->update(['billed_invoice_id' => $invoice->id]);
            }

            return $invoice->load(['patient', 'items', 'payments.receivedBy']);
        });
    }

    /**
     * Create a single-line consultation invoice atomically for a newly checked-in visit.
     * Copies the service's current default_price at check-in time; due today (Kampala).
     */
    public function createConsultationInvoice(User $actor, Visit $visit, Service $service): Invoice
    {
        $price = max(0, (int) $service->default_price);
        $today = ClinicTime::today()['date'];

        return $this->create($actor, [
            'patient_id' => $visit->patient_id,
            'visit_id' => $visit->id,
            'invoice_type' => Invoice::TYPE_CONSULTATION,
            'due_date' => $today,
            'discount_amount' => 0,
            'insurance_amount' => 0,
            'items' => [
                [
                    'service_id' => $service->id,
                    'description' => $service->name,
                    'quantity' => 1,
                    'unit_price' => $price,
                ],
            ],
        ]);
    }

    /**
     * Narrowly scoped method for clearing a consultation invoice via an active,
     * consultation-covering patient insurance policy (sets insurance_amount = subtotal,
     * patient total = 0, status = paid using the existing total-zero logic).
     */
    public function applyConsultationInsurance(
        User $actor,
        Invoice $invoice,
        string $providerName,
        ?int $providerId = null,
        ?int $patientInsuranceId = null
    ): Invoice {
        return DB::transaction(function () use ($invoice, $providerName, $providerId, $patientInsuranceId) {
            $locked = Invoice::whereKey($invoice->id)->lockForUpdate()->firstOrFail();

            if ($locked->invoice_type !== Invoice::TYPE_CONSULTATION) {
                throw new HttpException(422, 'Insurance consultation clearance applies only to consultation invoices.');
            }
            if ($locked->status === 'void') {
                throw new HttpException(409, 'Cannot apply insurance to a voided consultation invoice.');
            }
            $netPaid = (int) Payment::where('invoice_id', $locked->id)->sum('amount');
            $hasAnyPayments = Payment::where('invoice_id', $locked->id)->exists();
            if ($netPaid > 0 || $hasAnyPayments) {
                throw new HttpException(409, 'Payments have already been recorded on this consultation invoice.');
            }

            $locked->update([
                'insurance_amount' => (int) $locked->subtotal,
                'insurance_provider_name' => $providerName,
                'insurance_provider_id' => $providerId,
                'patient_insurance_id' => $patientInsuranceId,
                'total' => 0,
                'balance' => 0,
                'status' => 'paid',
            ]);

            return $locked->fresh()->load(['patient', 'items', 'payments.receivedBy']);
        });
    }

    /**
     * Revert an insurance-cleared consultation invoice back to unpaid/issued.
     */
    public function revertConsultationInsurance(User $actor, Invoice $invoice): Invoice
    {
        return DB::transaction(function () use ($invoice) {
            $locked = Invoice::whereKey($invoice->id)->lockForUpdate()->firstOrFail();

            if ($locked->invoice_type !== Invoice::TYPE_CONSULTATION) {
                throw new HttpException(409, 'Only consultation invoices can revert consultation insurance clearance.');
            }
            if ($locked->status === Invoice::STATUS_VOID) {
                throw new HttpException(409, 'Cannot revert insurance on a voided consultation invoice.');
            }
            $netPaid = (int) Payment::where('invoice_id', $locked->id)->sum('amount');
            if ($netPaid > 0) {
                throw new HttpException(409, 'Payments have already been recorded on this consultation invoice.');
            }

            $subtotal = (int) $locked->subtotal;
            $locked->update([
                'insurance_amount' => 0,
                'insurance_provider_name' => null,
                'insurance_provider_id' => null,
                'patient_insurance_id' => null,
                'total' => $subtotal,
                'balance' => $subtotal,
                'status' => $subtotal === 0 ? Invoice::STATUS_PAID : Invoice::STATUS_ISSUED,
            ]);

            return $locked->fresh()->load(['patient', 'items', 'payments.receivedBy']);
        });
    }

    /**
     * Record a positive payment against an invoice inside a DB transaction.
     * Hooks consultation-fee clearance when a consultation invoice reaches balance 0.
     *
     * @return array{invoice: Invoice, payment: Payment}
     */
    public function recordPayment(User $actor, Invoice $invoice, array $data): array
    {
        return DB::transaction(function () use ($actor, $invoice, $data) {
            $locked = Invoice::where('id', $invoice->id)->lockForUpdate()->firstOrFail();

            if ($locked->status === Invoice::STATUS_VOID) {
                throw new HttpException(422, 'Cannot record a payment on a voided invoice.');
            }
            if ($locked->status === Invoice::STATUS_ABANDONED) {
                throw new HttpException(422, 'Cannot record a payment on an abandoned invoice.');
            }

            $amount = (int) $data['amount'];
            if ($amount <= 0) {
                throw new HttpException(422, 'Payment amount must be a positive whole shilling amount.');
            }
            if ($amount > $locked->balance) {
                throw new HttpException(422, sprintf(
                    'Payment amount (UGX %s) exceeds remaining balance (UGX %s).',
                    number_format($amount),
                    number_format($locked->balance)
                ));
            }

            $payment = Payment::create([
                'receipt_number' => $this->sequences->next('receipt', 'RCP-', 6, 1),
                'invoice_id' => $locked->id,
                'patient_id' => $locked->patient_id,
                'amount' => $amount,
                'method' => $data['method'],
                'reference' => $data['reference'] ?? null,
                'paid_at' => isset($data['paid_at']) ? Carbon::parse($data['paid_at']) : now(),
                'received_by' => $actor->id,
                'notes' => $data['notes'] ?? null,
            ]);

            $this->recalculateInvoice($locked);
            $locked->refresh();

            // Consultation fee gate hook: full payment clears awaiting_consultation_fee -> waiting_for_doctor
            if ($locked->invoice_type === Invoice::TYPE_CONSULTATION && (int) $locked->balance === 0) {
                $visit = Visit::query()
                    ->where('consultation_invoice_id', $locked->id)
                    ->where('status', Visit::STATUS_AWAITING_CONSULTATION_FEE)
                    ->lockForUpdate()
                    ->first();

                if ($visit) {
                    $visit->update([
                        'consultation_cleared_via' => Visit::CLEARED_PAYMENT,
                        'consultation_cleared_at' => now(),
                        'consultation_cleared_by' => $actor->id,
                    ]);

                    $this->stateMachine()->transition(
                        $visit,
                        Visit::STATUS_WAITING_FOR_DOCTOR,
                        $actor,
                        null,
                        systemTransition: true
                    );

                    // Close any pending waiver request on this visit now that it is paid
                    WaiverRequest::where('visit_id', $visit->id)
                        ->where('status', WaiverRequest::STATUS_PENDING)
                        ->update([
                            'status' => WaiverRequest::STATUS_REJECTED,
                            'decided_by' => $actor->id,
                            'decided_at' => now(),
                            'decision_note' => 'Consultation fee paid in full',
                        ]);

                    AuditLog::record(
                        action: 'consultation_cleared',
                        auditableType: 'Visit',
                        auditableId: $visit->id,
                        newValues: [
                            'via' => Visit::CLEARED_PAYMENT,
                            'invoice_id' => $locked->id,
                            'invoice_number' => $locked->invoice_number,
                            'receipt_number' => $payment->receipt_number,
                            'amount' => (int) $locked->subtotal,
                            'user_id' => $actor->id,
                        ],
                        isFinancial: true
                    );
                }
            }

            // Treatment invoice payment hook: when balance reaches 0, advance awaiting_payment
            // -> awaiting_medicine (if clinic-supplied items remain pending) or -> completed.
            if ($locked->invoice_type === Invoice::TYPE_TREATMENT && (int) $locked->balance === 0 && $locked->visit_id) {
                $visit = Visit::whereKey($locked->visit_id)->lockForUpdate()->first();
                if ($visit && $visit->status === Visit::STATUS_AWAITING_PAYMENT) {
                    $hasPendingClinicMedicines = PrescriptionItem::query()
                        ->whereHas('prescription', fn ($q) => $q->where('visit_id', $visit->id))
                        ->where('supplied_by_clinic', true)
                        ->where('collection_status', PrescriptionItem::COLLECTION_PENDING)
                        ->exists();

                    $nextStatus = $hasPendingClinicMedicines
                        ? Visit::STATUS_AWAITING_MEDICINE
                        : Visit::STATUS_COMPLETED;

                    $this->stateMachine()->transition(
                        $visit,
                        $nextStatus,
                        $actor,
                        null,
                        systemTransition: true
                    );
                }
            }

            return [
                'invoice' => $locked->fresh()->load(['patient', 'items', 'payments.receivedBy']),
                'payment' => $payment->load('receivedBy'),
            ];
        });
    }

    /**
     * Reverse a payment by creating a negative offset payment (payments are never deleted).
     * For consultation invoices:
     * - If the visit has already started (with_doctor or beyond), reject with 409.
     * - If the visit is waiting_for_doctor and balance becomes > 0, move it back to awaiting_consultation_fee.
     * - If the visit was left_without_being_seen and net paid becomes 0, void the invoice and resolve review.
     */
    public function reversePayment(User $actor, Payment $payment, string $reason): Invoice
    {
        return DB::transaction(function () use ($actor, $payment, $reason) {
            $lockedPayment = Payment::where('id', $payment->id)->lockForUpdate()->firstOrFail();
            if ($lockedPayment->amount <= 0) {
                throw new HttpException(422, 'Cannot reverse a reversal entry.');
            }

            $alreadyReversed = Payment::where('reversed_payment_id', $lockedPayment->id)->exists();
            if ($alreadyReversed) {
                throw new HttpException(422, 'This payment has already been reversed.');
            }

            $lockedInvoice = Invoice::where('id', $lockedPayment->invoice_id)->lockForUpdate()->firstOrFail();

            $linkedVisit = null;
            if ($lockedInvoice->invoice_type === Invoice::TYPE_CONSULTATION) {
                $visits = Visit::query()
                    ->where('consultation_invoice_id', $lockedInvoice->id)
                    ->lockForUpdate()
                    ->get();

                $progressedVisit = $visits->first(fn (Visit $v) => in_array($v->status, [
                    Visit::STATUS_WITH_DOCTOR,
                    Visit::STATUS_READY_FOR_BILLING,
                    Visit::STATUS_AWAITING_PAYMENT,
                    Visit::STATUS_AWAITING_MEDICINE,
                    Visit::STATUS_COMPLETED,
                ], true));

                if ($progressedVisit) {
                    throw new HttpException(
                        409,
                        sprintf(
                            "Cannot reverse a consultation payment because visit #%d is already '%s'. Handle this manually as Admin.",
                            $progressedVisit->id,
                            $progressedVisit->status
                        )
                    );
                }

                $linkedVisit = $visits->first(fn (Visit $v) => $v->status === Visit::STATUS_WAITING_FOR_DOCTOR)
                    ?? $visits->first(fn (Visit $v) => $v->status === Visit::STATUS_LEFT_WITHOUT_BEING_SEEN)
                    ?? $visits->first();
            } elseif ($lockedInvoice->invoice_type === Invoice::TYPE_TREATMENT && $lockedInvoice->visit_id) {
                $linkedVisit = Visit::whereKey($lockedInvoice->visit_id)->lockForUpdate()->first();
                if ($linkedVisit) {
                    if ($linkedVisit->status === Visit::STATUS_COMPLETED) {
                        throw new HttpException(
                            409,
                            'This visit is already completed. An Admin must handle this payment adjustment manually.'
                        );
                    }

                    $anyHandedOver = PrescriptionItem::query()
                        ->whereHas('prescription', fn ($q) => $q->where('visit_id', $linkedVisit->id))
                        ->where('supplied_by_clinic', true)
                        ->where(function ($q) {
                            $q->where('collection_status', PrescriptionItem::COLLECTION_HANDED_OVER)
                                ->orWhereNotNull('handed_over_at');
                        })
                        ->exists();

                    if ($anyHandedOver) {
                        throw new HttpException(
                            409,
                            'Medicine has already been handed over for this visit. An Admin must handle this payment reversal manually.'
                        );
                    }
                }
            }

            $reversal = Payment::create([
                'receipt_number' => $this->sequences->next('receipt', 'REV-', 6, 1),
                'invoice_id' => $lockedInvoice->id,
                'patient_id' => $lockedInvoice->patient_id,
                'amount' => -1 * $lockedPayment->amount,
                'method' => $lockedPayment->method,
                'reference' => $lockedPayment->receipt_number,
                'paid_at' => now(),
                'received_by' => $actor->id,
                'notes' => 'Reversal: ' . $reason,
                'reversed_payment_id' => $lockedPayment->id,
            ]);

            AuditLog::record(
                action: 'reversed',
                auditableType: 'Payment',
                auditableId: $lockedPayment->id,
                newValues: [
                    'reversal_payment_id' => $reversal->id,
                    'amount' => $reversal->amount,
                    'reason' => $reason,
                ],
                isFinancial: true
            );

            $this->recalculateInvoice($lockedInvoice);
            $lockedInvoice->refresh();

            if ($linkedVisit && $lockedInvoice->invoice_type === Invoice::TYPE_CONSULTATION) {
                if ($linkedVisit->status === Visit::STATUS_WAITING_FOR_DOCTOR && (int) $lockedInvoice->balance > 0) {
                    $linkedVisit->update([
                        'consultation_cleared_via' => null,
                        'consultation_cleared_at' => null,
                        'consultation_cleared_by' => null,
                    ]);

                    $this->stateMachine()->transition(
                        $linkedVisit,
                        Visit::STATUS_AWAITING_CONSULTATION_FEE,
                        $actor,
                        'Consultation payment reversed: ' . $reason,
                        systemTransition: true
                    );
                } elseif ($linkedVisit->status === Visit::STATUS_LEFT_WITHOUT_BEING_SEEN && (int) $lockedInvoice->amount_paid === 0) {
                    // Never leave an unpaid/abandoned consultation invoice open when amount_paid reaches 0
                    $voidReason = 'Payment reversed after patient left: ' . $reason;
                    $lockedInvoice->update([
                        'status' => Invoice::STATUS_VOID,
                        'void_reason' => $voidReason,
                        'balance' => 0,
                    ]);
                    $linkedVisit->update([
                        'needs_admin_review' => false,
                        'review_resolved_at' => now(),
                        'review_resolved_by' => $actor->id,
                        'review_note' => trim(($linkedVisit->review_note ? $linkedVisit->review_note . ' ' : '') . "Resolved via payment reversal ({$reversal->receipt_number})."),
                    ]);
                }
            } elseif ($linkedVisit && $lockedInvoice->invoice_type === Invoice::TYPE_TREATMENT) {
                if ($linkedVisit->status === Visit::STATUS_AWAITING_MEDICINE && (int) $lockedInvoice->balance > 0) {
                    $this->stateMachine()->transition(
                        $linkedVisit,
                        Visit::STATUS_AWAITING_PAYMENT,
                        $actor,
                        'Treatment payment reversed: ' . $reason,
                        systemTransition: true
                    );
                }
            }

            return $lockedInvoice->fresh()->load(['patient', 'items', 'payments.receivedBy']);
        });
    }

    /**
     * Void an invoice with a required reason and release any billed treatment plan items.
     */
    public function voidInvoice(User $actor, Invoice $invoice, string $reason): Invoice
    {
        return DB::transaction(function () use ($actor, $invoice, $reason) {
            $locked = Invoice::where('id', $invoice->id)->lockForUpdate()->firstOrFail();

            if ($locked->status === Invoice::STATUS_VOID) {
                throw new HttpException(422, 'Invoice is already void.');
            }

            if ($locked->amount_paid > 0) {
                throw new HttpException(422, 'Reverse recorded payments before voiding this invoice.');
            }

            $locked->update([
                'status' => Invoice::STATUS_VOID,
                'void_reason' => $reason,
                'balance' => 0,
            ]);

            // Release billed treatment plan items, performed visit services, and prescription items
            TreatmentPlanItem::where('billed_invoice_id', $locked->id)
                ->update(['billed_invoice_id' => null]);
            VisitService::where('billed_invoice_id', $locked->id)
                ->update(['billed_invoice_id' => null]);
            PrescriptionItem::where('billed_invoice_id', $locked->id)
                ->update(['billed_invoice_id' => null]);

            // If this is a visit's treatment invoice in awaiting_payment, return visit to ready_for_billing
            if ($locked->invoice_type === Invoice::TYPE_TREATMENT && $locked->visit_id) {
                $visit = Visit::whereKey($locked->visit_id)->lockForUpdate()->first();
                if ($visit && $visit->status === Visit::STATUS_AWAITING_PAYMENT) {
                    $visit->update([
                        'billing_issued_at' => null,
                        'billing_issued_by' => null,
                    ]);

                    $this->stateMachine()->transition(
                        $visit,
                        Visit::STATUS_READY_FOR_BILLING,
                        $actor,
                        'Treatment invoice voided: ' . $reason,
                        systemTransition: true
                    );
                }
            }

            AuditLog::record(
                action: 'voided',
                auditableType: 'Invoice',
                auditableId: $locked->id,
                newValues: ['void_reason' => $reason],
                isFinancial: true
            );

            return $locked->fresh()->load(['patient', 'items', 'payments.receivedBy']);
        });
    }

    private function recalculateInvoice(Invoice $invoice): void
    {
        $paid = (int) Payment::where('invoice_id', $invoice->id)->sum('amount');

        // Abandoned invoices are terminal ("Closed: patient left"): keep status 'abandoned'
        // and balance 0 while accurately reflecting amount_paid.
        if ($invoice->status === Invoice::STATUS_ABANDONED) {
            $invoice->update([
                'amount_paid' => $paid,
                'balance' => 0,
            ]);

            return;
        }

        $balance = max(0, $invoice->total - $paid);

        $status = $invoice->status;
        if ($status !== Invoice::STATUS_VOID) {
            if ($balance === 0 && $invoice->total >= 0) {
                $status = Invoice::STATUS_PAID;
            } elseif ($paid > 0) {
                $status = Invoice::STATUS_PARTIALLY_PAID;
            } else {
                $status = Invoice::STATUS_ISSUED;
            }
        }

        $invoice->update([
            'amount_paid' => $paid,
            'balance' => $balance,
            'status' => $status,
        ]);
    }
}
