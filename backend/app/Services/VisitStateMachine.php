<?php

namespace App\Services;

use App\Enums\Role;
use App\Models\Appointment;
use App\Models\AuditLog;
use App\Models\Invoice;
use App\Models\Payment;
use App\Models\User;
use App\Models\Visit;
use App\Models\WaiverRequest;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpKernel\Exception\HttpException;

/**
 * Single source of truth for Visit and Appointment status transitions.
 */
class VisitStateMachine
{
    /**
     * Allowed Visit transitions: from_status => [to_status => rule].
     *
     * Role keys:
     * - 'system_only': internal clearing/reversal paths only (never exposed as a manual endpoint)
     * - 'assigned_dentist_or_admin': assigned Dentist ($visit->dentist_id === $actor->id) or Admin
     * - 'receptionist_or_admin': Receptionist or Admin
     * - 'billing_or_admin': Receptionist, Accountant, or Admin
     * - 'system_or_receptionist_or_admin': automated end-of-day command (actor=null), Receptionist, or Admin
     */
    public const VISIT_TRANSITIONS = [
        Visit::STATUS_AWAITING_CONSULTATION_FEE => [
            Visit::STATUS_WAITING_FOR_DOCTOR => [
                'role' => 'system_only',
                'requires_reason' => false,
                'timestamp' => null,
                'appointment_status' => null,
            ],
            Visit::STATUS_LEFT_WITHOUT_BEING_SEEN => [
                'role' => 'system_or_receptionist_or_admin',
                'requires_reason' => true,
                'timestamp' => 'left_at',
                'appointment_status' => 'cancelled',
            ],
            Visit::STATUS_CANCELLED => [
                'role' => 'receptionist_or_admin',
                'requires_reason' => true,
                'timestamp' => null,
                'appointment_status' => 'restore_previous',
            ],
        ],
        Visit::STATUS_WAITING_FOR_DOCTOR => [
            Visit::STATUS_AWAITING_CONSULTATION_FEE => [
                'role' => 'system_only',
                'requires_reason' => false,
                'timestamp' => null,
                'appointment_status' => null,
            ],
            Visit::STATUS_WITH_DOCTOR => [
                'role' => 'assigned_dentist_or_admin',
                'requires_reason' => false,
                'timestamp' => 'started_at',
                'appointment_status' => 'in_progress',
            ],
            Visit::STATUS_LEFT_WITHOUT_BEING_SEEN => [
                'role' => 'system_or_receptionist_or_admin',
                'requires_reason' => true,
                'timestamp' => 'left_at',
                'appointment_status' => 'cancelled',
            ],
            Visit::STATUS_CANCELLED => [
                'role' => 'receptionist_or_admin',
                'requires_reason' => true,
                'timestamp' => null,
                'appointment_status' => 'restore_previous',
            ],
        ],
        Visit::STATUS_WITH_DOCTOR => [
            Visit::STATUS_READY_FOR_BILLING => [
                'role' => 'assigned_dentist_or_admin',
                'requires_reason' => false,
                'timestamp' => 'sent_to_billing_at',
                'appointment_status' => 'completed',
            ],
        ],
        Visit::STATUS_READY_FOR_BILLING => [
            Visit::STATUS_WITH_DOCTOR => [
                'role' => 'receptionist_or_admin',
                'requires_reason' => true,
                'timestamp' => null,
                'appointment_status' => 'in_progress',
            ],
            Visit::STATUS_AWAITING_PAYMENT => [
                'role' => 'system_only',
                'requires_reason' => false,
                'timestamp' => null,
                'appointment_status' => null,
            ],
            Visit::STATUS_AWAITING_MEDICINE => [
                'role' => 'system_only',
                'requires_reason' => false,
                'timestamp' => null,
                'appointment_status' => null,
            ],
            Visit::STATUS_COMPLETED => [
                'role' => 'system_only',
                'requires_reason' => false,
                'timestamp' => 'completed_at',
                'appointment_status' => null,
            ],
        ],
        Visit::STATUS_AWAITING_PAYMENT => [
            Visit::STATUS_READY_FOR_BILLING => [
                'role' => 'system_only',
                'requires_reason' => false,
                'timestamp' => null,
                'appointment_status' => null,
            ],
            Visit::STATUS_AWAITING_MEDICINE => [
                'role' => 'system_only',
                'requires_reason' => false,
                'timestamp' => null,
                'appointment_status' => null,
            ],
            Visit::STATUS_COMPLETED => [
                'role' => 'system_only',
                'requires_reason' => false,
                'timestamp' => 'completed_at',
                'appointment_status' => null,
            ],
        ],
        Visit::STATUS_AWAITING_MEDICINE => [
            Visit::STATUS_AWAITING_PAYMENT => [
                'role' => 'system_only',
                'requires_reason' => false,
                'timestamp' => null,
                'appointment_status' => null,
            ],
            Visit::STATUS_COMPLETED => [
                'role' => 'system_only',
                'requires_reason' => false,
                'timestamp' => 'completed_at',
                'appointment_status' => null,
            ],
        ],
        // Terminal statuses
        Visit::STATUS_COMPLETED => [],
        Visit::STATUS_LEFT_WITHOUT_BEING_SEEN => [],
        Visit::STATUS_CANCELLED => [],
    ];

    /**
     * Appointment statuses that can ONLY be set via Visit transitions (never via PATCH /appointments/{id}/status).
     */
    public const VISIT_OWNED_APPOINTMENT_STATUSES = [
        'checked_in',
        'in_progress',
        'completed',
    ];

    /**
     * Allowed direct transitions via PATCH /api/v1/appointments/{id}/status.
     */
    public const APPOINTMENT_DIRECT_TRANSITIONS = [
        'scheduled' => ['confirmed', 'cancelled', 'no_show'],
        'confirmed' => ['scheduled', 'cancelled', 'no_show'],
        'cancelled' => ['scheduled'],
        'no_show' => ['scheduled'],
        'checked_in' => [],
        'in_progress' => [],
        'completed' => [],
    ];

    public function canTransitionVisit(string $from, string $to): bool
    {
        return isset(self::VISIT_TRANSITIONS[$from][$to]);
    }

    /**
     * Transition a visit through the state machine, syncing its linked appointment,
     * handling consultation invoice lifecycle rules, and writing `visit_status_changed`.
     */
    public function transition(
        Visit $visit,
        string $to,
        ?User $actor,
        ?string $reason = null,
        bool $systemTransition = false
    ): Visit {
        return DB::transaction(function () use ($visit, $to, $actor, $reason, $systemTransition) {
            $locked = Visit::whereKey($visit->id)->lockForUpdate()->firstOrFail();
            $from = $locked->status;

            if (! in_array($to, Visit::STATUSES, true)) {
                throw new HttpException(422, "Unknown visit status '{$to}'.");
            }

            $rule = self::VISIT_TRANSITIONS[$from][$to] ?? null;
            if ($rule === null) {
                throw new HttpException(
                    409,
                    "Cannot move visit to '{$to}' because its current status is '{$from}'."
                );
            }

            $this->assertRoleAllowed($locked, $actor, $rule['role'], $systemTransition);

            // Defence in depth: starting a consultation requires fee clearance unless not required.
            if ($to === Visit::STATUS_WITH_DOCTOR) {
                if ($locked->consultation_required && $locked->consultation_cleared_at === null) {
                    throw new HttpException(409, 'The consultation fee has not been cleared.');
                }
            }

            $cleanReason = $reason !== null ? trim($reason) : null;
            if ($rule['requires_reason'] && ($cleanReason === null || $cleanReason === '')) {
                throw new HttpException(422, 'A reason is required for this status change.');
            }

            $updates = ['status' => $to];
            if ($rule['timestamp'] !== null) {
                $updates[$rule['timestamp']] = now();
            }
            if ($cleanReason !== null && $cleanReason !== '') {
                $updates['status_reason'] = $cleanReason;
            }

            // Consultation invoice lifecycle for leaving or undoing check-in
            if ($to === Visit::STATUS_LEFT_WITHOUT_BEING_SEEN) {
                $reviewUpdates = $this->handleInvoiceOnLeave($locked, $actor);
                $updates = [...$updates, ...$reviewUpdates];
            } elseif ($to === Visit::STATUS_CANCELLED) {
                $this->handleInvoiceOnUndoCheckIn($locked, $actor, $cleanReason ?? 'Check-in undone');
            }

            $locked->update($updates);

            // Close any lingering pending waiver requests when a visit leaves or is cancelled
            if (in_array($to, [Visit::STATUS_LEFT_WITHOUT_BEING_SEEN, Visit::STATUS_CANCELLED], true)) {
                WaiverRequest::where('visit_id', $locked->id)
                    ->where('status', WaiverRequest::STATUS_PENDING)
                    ->update([
                        'status' => WaiverRequest::STATUS_REJECTED,
                        'decided_by' => $actor?->id,
                        'decided_at' => now(),
                        'decision_note' => $to === Visit::STATUS_LEFT_WITHOUT_BEING_SEEN
                            ? 'Visit closed: patient left before being seen'
                            : 'Visit cancelled: check-in undone',
                    ]);
            }

            // Sync linked appointment status
            if ($locked->appointment_id && $rule['appointment_status'] !== null) {
                $appt = Appointment::whereKey($locked->appointment_id)->lockForUpdate()->first();
                if ($appt) {
                    if ($rule['appointment_status'] === 'restore_previous') {
                        $prev = in_array($locked->previous_appointment_status, ['scheduled', 'confirmed'], true)
                            ? $locked->previous_appointment_status
                            : 'scheduled';
                        $appt->update(['status' => $prev]);
                    } elseif ($rule['appointment_status'] === 'cancelled' && $to === Visit::STATUS_LEFT_WITHOUT_BEING_SEEN) {
                        $noteLine = 'Left before being seen' . ($cleanReason ? ": {$cleanReason}" : '');
                        $appt->update([
                            'status' => 'cancelled',
                            'notes' => trim(($appt->notes ? $appt->notes . "\n" : '') . $noteLine),
                        ]);
                    } else {
                        $appt->update(['status' => $rule['appointment_status']]);
                    }
                }
            }

            AuditLog::record(
                action: 'visit_status_changed',
                auditableType: 'Visit',
                auditableId: $locked->id,
                oldValues: ['status' => $from],
                newValues: [
                    'status' => $to,
                    'user_id' => $actor?->id,
                    'reason' => $cleanReason,
                ],
            );

            return $locked->fresh([
                'patient',
                'dentist',
                'appointment',
                'checkedInBy',
                'consultationInvoice.payments',
                'consultationClearedBy',
                'pendingWaiverRequest.requestedBy',
            ]);
        });
    }

    /**
     * Handle consultation invoice when a patient leaves without being seen.
     * - No payments -> auto-void with "Left before being seen".
     * - Has payments -> keep invoice as paid (balance 0 so never in outstanding balances),
     *   flag visit needs_admin_review = true with a descriptive note.
     */
    private function handleInvoiceOnLeave(Visit $visit, ?User $actor): array
    {
        if (! $visit->consultation_invoice_id) {
            return [];
        }

        // If this visit was cleared via same-day credit from an earlier paid visit,
        // flag this visit for review without voiding the earlier paid invoice.
        $invoice = Invoice::whereKey($visit->consultation_invoice_id)->lockForUpdate()->first();
        if (! $invoice || $invoice->status === 'void') {
            return [];
        }

        $netPaid = (int) Payment::where('invoice_id', $invoice->id)->sum('amount');
        if ($netPaid <= 0) {
            $invoice->update([
                'status' => 'void',
                'void_reason' => 'Left before being seen',
                'balance' => 0,
            ]);

            AuditLog::record(
                action: 'voided',
                auditableType: 'Invoice',
                auditableId: $invoice->id,
                newValues: [
                    'void_reason' => 'Left before being seen',
                    'visit_id' => $visit->id,
                    'user_id' => $actor?->id,
                ],
                isFinancial: true
            );

            return [];
        }

        // Payments exist:
        // - Partial consultation payment -> status 'abandoned' ("Closed: patient left"), balance 0,
        //   keeping total & amount_paid unchanged.
        // - Full consultation payment -> stays 'paid', balance 0.
        // In both cases flag the visit for Admin review.
        $isPartial = $netPaid < (int) $invoice->total;
        if ($isPartial) {
            $invoice->update([
                'status' => Invoice::STATUS_ABANDONED,
                'balance' => 0,
            ]);
        } elseif ($invoice->balance > 0 || $invoice->status !== Invoice::STATUS_PAID) {
            $invoice->update([
                'status' => Invoice::STATUS_PAID,
                'balance' => 0,
            ]);
        }

        $latestReceipt = Payment::where('invoice_id', $invoice->id)
            ->where('amount', '>', 0)
            ->latest('paid_at')
            ->value('receipt_number');

        $note = $netPaid < $invoice->subtotal
            ? sprintf(
                'Patient left before being seen after partial payment of UGX %s (of UGX %s)%s.',
                number_format($netPaid),
                number_format($invoice->subtotal),
                $latestReceipt ? " on {$latestReceipt}" : ''
            )
            : sprintf(
                'Patient left before being seen after paying UGX %s%s.',
                number_format($netPaid),
                $latestReceipt ? " on {$latestReceipt}" : ''
            );

        return [
            'needs_admin_review' => true,
            'review_note' => $note,
        ];
    }

    /**
     * Handle consultation invoice on undo check-in (cancelled).
     * - If payments exist -> 409 conflict.
     * - If unpaid -> auto-void.
     * - If credited from an earlier visit -> detach and restore earlier visit's review flag.
     */
    private function handleInvoiceOnUndoCheckIn(Visit $visit, ?User $actor, string $reason): void
    {
        if (! $visit->consultation_invoice_id) {
            return;
        }

        if ($visit->consultation_cleared_via === Visit::CLEARED_CREDIT && $visit->credited_from_visit_id) {
            Visit::whereKey($visit->credited_from_visit_id)->update([
                'needs_admin_review' => true,
                'review_resolved_at' => null,
                'review_resolved_by' => null,
            ]);
            $visit->update(['credited_from_visit_id' => null]);

            return;
        }

        $invoice = Invoice::whereKey($visit->consultation_invoice_id)->lockForUpdate()->first();
        if (! $invoice || $invoice->status === 'void') {
            return;
        }

        $netPaid = (int) Payment::where('invoice_id', $invoice->id)->sum('amount');
        if ($netPaid > 0) {
            throw new HttpException(
                409,
                'A payment was recorded. Mark the patient as left, or ask an Admin to reverse the payment.'
            );
        }

        $voidReason = 'Check-in undone: ' . $reason;
        $invoice->update([
            'status' => 'void',
            'void_reason' => $voidReason,
            'balance' => 0,
        ]);

        AuditLog::record(
            action: 'voided',
            auditableType: 'Invoice',
            auditableId: $invoice->id,
            newValues: [
                'void_reason' => $voidReason,
                'visit_id' => $visit->id,
                'user_id' => $actor?->id,
            ],
            isFinancial: true
        );
    }

    /**
     * Validate a direct appointment status change via PATCH /api/v1/appointments/{id}/status.
     */
    public function assertDirectAppointmentTransition(string $from, string $to): void
    {
        if (in_array($to, self::VISIT_OWNED_APPOINTMENT_STATUSES, true)) {
            throw new HttpException(409, 'Use the visit actions to check in, start, or complete an appointment.');
        }

        if ($from === 'completed') {
            throw new HttpException(409, "Cannot change appointment status because its current status is 'completed'.");
        }

        if ($from === $to) {
            return;
        }

        $allowed = self::APPOINTMENT_DIRECT_TRANSITIONS[$from] ?? [];
        if (! in_array($to, $allowed, true)) {
            throw new HttpException(
                409,
                "Cannot move appointment to '{$to}' because its current status is '{$from}'. Use the visit actions."
            );
        }
    }

    private function assertRoleAllowed(Visit $visit, ?User $actor, string $roleRule, bool $systemTransition): void
    {
        if ($roleRule === 'system_only') {
            if (! $systemTransition) {
                throw new HttpException(403, 'This visit transition is performed automatically by the system.');
            }

            return;
        }

        if ($roleRule === 'system_or_receptionist_or_admin' && $actor === null) {
            return;
        }

        if ($actor === null) {
            throw new HttpException(403, 'Authentication is required for this visit transition.');
        }

        $allowed = match ($roleRule) {
            'assigned_dentist_or_admin' => $actor->role === Role::Admin
                || ($actor->role === Role::Dentist && $visit->dentist_id === $actor->id),
            'receptionist_or_admin', 'system_or_receptionist_or_admin' => in_array(
                $actor->role,
                [Role::Admin, Role::Receptionist],
                true
            ),
            'billing_or_admin' => in_array(
                $actor->role,
                [Role::Admin, Role::Receptionist, Role::Accountant],
                true
            ),
            default => false,
        };

        if (! $allowed) {
            throw new HttpException(403, 'You do not have permission to perform this visit action.');
        }
    }
}
