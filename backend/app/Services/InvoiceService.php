<?php

namespace App\Services;

use App\Enums\Role;
use App\Models\AuditLog;
use App\Models\Invoice;
use App\Models\Payment;
use App\Models\Setting;
use App\Models\TreatmentPlanItem;
use App\Models\User;
use App\Support\ClinicTime;
use Carbon\Carbon;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpKernel\Exception\HttpException;

class InvoiceService
{
    public function __construct(private readonly SequenceService $sequences) {}

    /**
     * Create an invoice in whole UGX shillings inside a DB transaction.
     * - Blocks double-billing of any treatment_plan_item_id with 409 Conflict.
     * - Enforces discount_approval_limit for non-Admin/Accountant users.
     */
    public function create(User $actor, array $data): Invoice
    {
        $discountAmount = max(0, (int) ($data['discount_amount'] ?? 0));
        $insuranceAmount = max(0, (int) ($data['insurance_amount'] ?? 0));

        // Enforce discount approval limit for Receptionist
        $approvalLimit = (int) (Setting::where('key', 'discount_approval_limit')->value('value') ?? 50000);
        if ($discountAmount > $approvalLimit && ! in_array($actor->role, [Role::Admin, Role::Accountant], true)) {
            throw new HttpException(422, sprintf(
                'Discounts above UGX %s require Admin or Accountant approval.',
                number_format($approvalLimit)
            ));
        }

        return DB::transaction(function () use ($actor, $data, $discountAmount, $insuranceAmount) {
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

            $cappedDiscount = min($discountAmount, $subtotal);
            $afterDiscount = max(0, $subtotal - $cappedDiscount);
            $cappedInsurance = min($insuranceAmount, $afterDiscount);
            $patientTotal = max(0, $afterDiscount - $cappedInsurance);

            $dueDays = Setting::getAllAsClinicArray()['invoice_due_days'];
            $dueDate = ! empty($data['due_date'])
                ? $data['due_date']
                : ClinicTime::now()->addDays($dueDays)->toDateString();

            $invoice = Invoice::create([
                'invoice_number' => $this->sequences->next('invoice', 'INV-', 6, 1),
                'patient_id' => (int) $data['patient_id'],
                'visit_id' => $data['visit_id'] ?? null,
                'issued_at' => now(),
                'due_date' => $dueDate,
                'subtotal' => $subtotal,
                'discount_amount' => $cappedDiscount,
                'discount_reason' => $data['discount_reason'] ?? null,
                'insurance_amount' => $cappedInsurance,
                'insurance_provider_name' => $data['insurance_provider_name'] ?? null,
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
     * Record a positive payment against an invoice inside a DB transaction.
     *
     * @return array{invoice: Invoice, payment: Payment}
     */
    public function recordPayment(User $actor, Invoice $invoice, array $data): array
    {
        return DB::transaction(function () use ($actor, $invoice, $data) {
            $locked = Invoice::where('id', $invoice->id)->lockForUpdate()->firstOrFail();

            if ($locked->status === 'void') {
                throw new HttpException(422, 'Cannot record a payment on a voided invoice.');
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

            return [
                'invoice' => $locked->fresh()->load(['patient', 'items', 'payments.receivedBy']),
                'payment' => $payment->load('receivedBy'),
            ];
        });
    }

    /**
     * Reverse a payment by creating a negative offset payment (payments are never deleted).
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

            return $lockedInvoice->fresh()->load(['patient', 'items', 'payments.receivedBy']);
        });
    }

    /**
     * Void an invoice with a required reason and release any billed treatment plan items.
     */
    public function voidInvoice(User $actor, Invoice $invoice, string $reason): Invoice
    {
        return DB::transaction(function () use ($invoice, $reason) {
            $locked = Invoice::where('id', $invoice->id)->lockForUpdate()->firstOrFail();

            if ($locked->status === 'void') {
                throw new HttpException(422, 'Invoice is already void.');
            }

            if ($locked->amount_paid > 0) {
                throw new HttpException(422, 'Reverse recorded payments before voiding this invoice.');
            }

            $locked->update([
                'status' => 'void',
                'void_reason' => $reason,
                'balance' => 0,
            ]);

            // Release treatment plan items so they can be re-billed on a new invoice
            TreatmentPlanItem::where('billed_invoice_id', $locked->id)
                ->update(['billed_invoice_id' => null]);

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
        $balance = max(0, $invoice->total - $paid);

        $status = $invoice->status;
        if ($status !== 'void') {
            if ($balance === 0 && $invoice->total >= 0) {
                $status = 'paid';
            } elseif ($paid > 0) {
                $status = 'partially_paid';
            } else {
                $status = 'issued';
            }
        }

        $invoice->update([
            'amount_paid' => $paid,
            'balance' => $balance,
            'status' => $status,
        ]);
    }
}
