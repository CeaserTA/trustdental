<?php

namespace Database\Seeders;

use App\Enums\Role;
use App\Models\Patient;
use App\Models\TreatmentPlan;
use App\Models\User;
use App\Models\Visit;
use Illuminate\Database\Seeder;

class ClinicalSeeder extends Seeder
{
    public function run(): void
    {
        if (Visit::count() > 0) {
            return;
        }

        $dentist = User::where('role', Role::Dentist)->where('is_active', true)->first();
        $patient = Patient::orderBy('id')->first();

        if (! $dentist || ! $patient) {
            return;
        }

        $visit = Visit::create([
            'patient_id' => $patient->id,
            'dentist_id' => $dentist->id,
            'visited_at' => now()->subDays(10)->setTime(10, 0),
            'chief_complaint' => 'Sharp pain on upper right premolar when drinking cold water',
            'diagnosis' => 'Irreversible pulpitis on Tooth 14',
            'treatment_notes' => 'Performed pulp extirpation under local anaesthesia, placed temporary dressing.',
            'teeth_treated' => '14',
            'follow_up_date' => now()->addDays(7)->toDateString(),
        ]);

        $plan = TreatmentPlan::create([
            'patient_id' => $patient->id,
            'dentist_id' => $dentist->id,
            'title' => 'Tooth 14 Root Canal & Crown Restoration',
            'status' => 'in_progress',
            'notes' => 'Two-visit endodontic therapy followed by composite core build-up.',
        ]);

        $plan->items()->createMany([
            [
                'tooth_number' => '14',
                'description' => 'Root Canal Therapy (Single/Premolar)',
                'quantity' => 1,
                'unit_price' => 350000,
                'status' => 'completed',
                'completed_at' => now()->subDays(10),
                'visit_id' => $visit->id,
            ],
            [
                'tooth_number' => '14',
                'description' => 'Composite Restoration / Core Build-up',
                'quantity' => 1,
                'unit_price' => 180000,
                'status' => 'planned',
            ],
        ]);
    }
}
