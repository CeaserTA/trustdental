<?php

namespace App\Console\Commands;

use App\Models\Visit;
use App\Services\DentistAvailabilityService;
use App\Services\VisitStateMachine;
use App\Support\ClinicTime;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Log;

class CloseUnseenVisitsCommand extends Command
{
    protected $signature = 'clinic:close-unseen-visits {--force : Run regardless of clinic closing time}';

    protected $description = 'Close visits still waiting for a doctor 30 minutes after clinic closing time (never touches with_doctor visits).';

    public function handle(
        DentistAvailabilityService $availability,
        VisitStateMachine $stateMachine
    ): int {
        $now = ClinicTime::now();
        $today = $now->toDateString();

        if (! $this->option('force')) {
            $clinicHours = $availability->clinicHoursForDate($today);
            if ($clinicHours === null) {
                $this->info("Clinic is closed on {$today}. Nothing to do.");
                return self::SUCCESS;
            }

            $cutoff = $clinicHours['close_at']->addMinutes(30);
            if ($now->lt($cutoff)) {
                $this->info("Before end-of-day cutoff ({$cutoff->format('H:i')} EAT). Skipping.");
                return self::SUCCESS;
            }
        }

        [, $endUtc] = ClinicTime::rangeBoundsUtc($today, $today);

        $waitingVisits = Visit::query()
            ->with(['patient', 'dentist', 'appointment', 'consultationInvoice'])
            ->whereIn('status', [
                Visit::STATUS_AWAITING_CONSULTATION_FEE,
                Visit::STATUS_WAITING_FOR_DOCTOR,
            ])
            ->where('checked_in_at', '<=', $endUtc->toDateTimeString())
            ->orderBy('checked_in_at')
            ->get();

        $closedCount = 0;
        foreach ($waitingVisits as $visit) {
            $stateMachine->transition(
                $visit,
                Visit::STATUS_LEFT_WITHOUT_BEING_SEEN,
                null,
                'Not seen by closing time'
            );
            $closedCount++;
        }

        // Never touch `with_doctor` visits — log/report them as an Admin warning.
        $stillWithDoctor = Visit::query()
            ->with(['patient', 'dentist'])
            ->where('status', Visit::STATUS_WITH_DOCTOR)
            ->where('checked_in_at', '<=', $endUtc->toDateTimeString())
            ->orderBy('checked_in_at')
            ->get();

        $this->info("Closed {$closedCount} waiting visit(s) as left_without_being_seen.");

        if ($stillWithDoctor->isNotEmpty()) {
            $summary = $stillWithDoctor->map(fn (Visit $v) => sprintf(
                'Visit #%d (%s with %s)',
                $v->id,
                $v->patient?->full_name ?? 'Patient',
                $v->dentist?->name ?? 'Dentist'
            ))->implode(', ');

            $warning = "Admin warning: {$stillWithDoctor->count()} visit(s) remain in with_doctor after closing: {$summary}";
            $this->warn($warning);
            Log::warning($warning);
        }

        return self::SUCCESS;
    }
}
