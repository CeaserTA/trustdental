<?php

namespace Database\Seeders;

use App\Enums\Role;
use App\Models\Patient;
use App\Models\User;
use App\Services\SequenceService;
use Illuminate\Database\Seeder;

class PatientSeeder extends Seeder
{
    public function run(): void
    {
        $receptionist = User::where('role', Role::Receptionist)->first() ?? User::first();
        $dentist = User::where('role', Role::Dentist)->first() ?? User::first();
        $sequences = app(SequenceService::class);

        $rows = [
            [
                'first_name' => 'Grace',
                'last_name' => 'Namukasa',
                'date_of_birth' => '1992-03-12',
                'gender' => 'female',
                'phone' => '+256 772 123 456',
                'email' => 'grace.namukasa@gmail.com',
                'address' => 'Plot 18, Ntinda Stretcher Road, Kampala',
                'occupation' => 'Accountant',
                'national_id' => 'CF92014102941K',
                'allergies' => 'Penicillin',
                'chronic_conditions' => 'Mild asthma',
                'contact' => ['name' => 'Peter Namukasa', 'relationship' => 'Spouse', 'phone' => '+256 772 554 321'],
            ],
            [
                'first_name' => 'David',
                'last_name' => 'Okello',
                'date_of_birth' => '1986-07-24',
                'gender' => 'male',
                'phone' => '+256 701 442 890',
                'email' => 'david.okello@kampalamail.ug',
                'address' => 'Bukoto Street, Kampala',
                'occupation' => 'Civil Engineer',
                'national_id' => 'CM86032104812P',
                'allergies' => null,
                'chronic_conditions' => 'Hypertension (controlled)',
                'contact' => ['name' => 'Mary Okello', 'relationship' => 'Sister', 'phone' => '+256 701 881 220'],
            ],
            [
                'first_name' => 'Joseph',
                'last_name' => 'Mukasa',
                'date_of_birth' => '1998-11-05',
                'gender' => 'male',
                'phone' => '+256 752 889 110',
                'email' => null,
                'address' => 'Kololo Hill Drive, Kampala',
                'occupation' => 'Software Developer',
                'national_id' => null,
                'allergies' => 'Latex',
                'chronic_conditions' => null,
                'contact' => ['name' => 'Sarah Mukasa', 'relationship' => 'Mother', 'phone' => '+256 772 901 334'],
            ],
        ];

        foreach ($rows as $row) {
            $existing = Patient::where('phone', $row['phone'])->first();
            if ($existing) {
                continue;
            }

            $patient = Patient::create([
                'patient_number' => $sequences->next('patient', 'TD-', 6, 101),
                'first_name' => $row['first_name'],
                'last_name' => $row['last_name'],
                'date_of_birth' => $row['date_of_birth'],
                'gender' => $row['gender'],
                'phone' => $row['phone'],
                'email' => $row['email'],
                'address' => $row['address'],
                'occupation' => $row['occupation'],
                'national_id' => $row['national_id'],
                'registered_by' => $receptionist->id,
            ]);

            $patient->emergencyContacts()->create($row['contact']);

            $patient->medicalHistory()->create([
                'allergies' => $row['allergies'],
                'chronic_conditions' => $row['chronic_conditions'],
                'is_pregnant' => false,
                'smoker' => false,
                'updated_by' => $dentist->id,
            ]);

            $patient->dentalHistory()->create([
                'last_dental_visit' => now()->subMonths(6)->toDateString(),
                'chief_complaint_at_registration' => 'Routine dental check-up and scaling',
                'updated_by' => $dentist->id,
            ]);
        }
    }
}
