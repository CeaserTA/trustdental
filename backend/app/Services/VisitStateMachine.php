<?php

namespace App\Services;

use App\Enums\Role;
use App\Models\Appointment;
use App\Models\AuditLog;
use App\Models\User;
use App\Models\Visit;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpKernel\Exception\HttpException;

/**
 * Single source of truth for Visit and Appointment status transitions.
 *
 * NOTE FOR NEXT TASK (Consultation Fee Gate):
 * `awaiting_consultation_fee` will be inserted immediately BEFORE `waiting_for_doctor`
 * in VISIT_TRANSITIONS below (check-in -> awaiting_consultation_fee -> waiting_for_doctor).
 * Adding a status or transition here is a one-place change.
 */
class VisitStateMachine
{
    /**
     * Allowed Visit transitions: from_status => [to_status => rule].
     *
     * Role keys:
     * - 'assigned_dentist_or_admin': assigned Dentist ($visit->dentist_id === $actor->id) or Admin
     * - 'receptionist_or_admin': Receptionist or Admin
     * - 'billing_or_admin': Receptionist, Accountant, or Admin
     * - 'system_or_receptionist_or_admin': automated end-of-day command (actor=null), Receptionist, or Admin
     */
    public const VISIT_TRANSITIONS = [
        // Future: Visit::STATUS_AWAITING_CONSULTATION_FEE => [Visit::STATUS_WAITING_FOR_DOCTOR => ...]
        Visit::STATUS_WAITING_FOR_DOCTOR => [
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
        // Defined and tested now; endpoints will be wired in later billing/medicine tasks.
        Visit::STATUS_READY_FOR_BILLING => [
            Visit::STATUS_AWAITING_PAYMENT => [
                'role' => 'billing_or_admin',
                'requires_reason' => false,
                'timestamp' => null,
                'appointment_status' => null,
            ],
        ],
        Visit::STATUS_AWAITING_PAYMENT => [
            Visit::STATUS_AWAITING_MEDICINE => [
                'role' => 'billing_or_admin',
                'requires_reason' => false,
                'timestamp' => null,
                'appointment_status' => null,
            ],
            Visit::STATUS_COMPLETED => [
                'role' => 'billing_or_admin',
                'requires_reason' => false,
                'timestamp' => 'completed_at',
                'appointment_status' => null,
            ],
        ],
        Visit::STATUS_AWAITING_MEDICINE => [
            Visit::STATUS_COMPLETED => [
                'role' => 'receptionist_or_admin',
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
     * Transition a visit through the state machine, syncing its linked appointment
     * and writing an audit log entry (`visit_status_changed`).
     */
    public function transition(
        Visit $visit,
        string $to,
        ?User $actor,
        ?string $reason = null
    ): Visit {
        return DB::transaction(function () use ($visit, $to, $actor, $reason) {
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

            $this->assertRoleAllowed($locked, $actor, $rule['role']);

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

            $locked->update($updates);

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

            return $locked->fresh(['patient', 'dentist', 'appointment', 'checkedInBy']);
        });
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

    private function assertRoleAllowed(Visit $visit, ?User $actor, string $roleRule): void
    {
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
