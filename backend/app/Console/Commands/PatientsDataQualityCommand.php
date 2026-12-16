<?php

namespace App\Console\Commands;

use App\Services\PatientSummaryService;
use Illuminate\Console\Command;

class PatientsDataQualityCommand extends Command
{
    protected $signature = 'patients:data-quality';

    protected $description = 'List existing patients with invalid Ugandan phone numbers or possible duplicates (read-only).';

    public function handle(PatientSummaryService $summary): int
    {
        $report = $summary->dataQualityReport();

        $this->info('=== Patients with invalid phone numbers ===');
        if (empty($report['invalid_phones'])) {
            $this->line('None found.');
        } else {
            $this->table(
                ['ID', 'Patient No.', 'Name', 'Phone'],
                array_map(fn ($r) => [$r['id'], $r['patient_number'], $r['full_name'], $r['phone']], $report['invalid_phones'])
            );
        }

        $this->newLine();
        $this->info('=== Possible duplicate patients ===');
        if (empty($report['possible_duplicates'])) {
            $this->line('None found.');
        } else {
            $rows = [];
            foreach ($report['possible_duplicates'] as $pair) {
                $p1 = $pair['patients'][0];
                $p2 = $pair['patients'][1];
                $rows[] = [
                    $pair['reason'],
                    "{$p1['patient_number']} {$p1['full_name']} ({$p1['phone']})",
                    "{$p2['patient_number']} {$p2['full_name']} ({$p2['phone']})",
                ];
            }
            $this->table(['Reason', 'Patient A', 'Patient B'], $rows);
        }

        return self::SUCCESS;
    }
}
