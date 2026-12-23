<?php

namespace Tests\Feature;

use App\Enums\Role;
use App\Models\Appointment;
use App\Models\AuditLog;
use App\Models\Patient;
use App\Models\User;
use Database\Seeders\UserSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

class PatientsAndAppointmentsTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(UserSeeder::class);
    }

    public function test_receptionist_can_register_patient_and_check_duplicates(): void
    {
        $receptionist = User::where('role', Role::Receptionist)->firstOrFail();

        $res = $this->actingAs($receptionist)->postJson('/api/v1/patients', [
            'first_name' => 'Grace',
            'last_name' => 'Namukasa',
            'date_of_birth' => '1992-03-12',
            'gender' => 'female',
            'phone' => '+256 772 123 456',
            'address' => 'Ntinda, Kampala',
            'district' => 'Kampala',
        ]);

        $res->assertCreated()
            ->assertJsonPath('data.patient_number', 'TD-000101')
            ->assertJsonPath('data.full_name', 'Namukasa Grace')
            ->assertJsonPath('data.district', 'Kampala');

        $dup = $this->actingAs($receptionist)->postJson('/api/v1/patients/check-duplicate', [
            'first_name' => 'Grace',
            'last_name' => 'Namukasa',
            'phone' => '0772123456',
        ]);

        $dup->assertOk()->assertJsonCount(1, 'matches');

        // Search works by full name (both orders), 07xx Ugandan phone, and hyphen-less patient number
        foreach (['Namukasa Grace', 'Grace Namukasa', '0772123456', '0772 123 456', 'TD000101'] as $q) {
            $this->actingAs($receptionist)
                ->getJson('/api/v1/patients?search=' . urlencode($q))
                ->assertOk()
                ->assertJsonCount(1, 'data')
                ->assertJsonPath('data.0.patient_number', 'TD-000101');
        }

        // Invalid Ugandan phone numbers (letters or wrong digit length) are rejected with 422
        foreach (['+256 UYIOOOWOORRRR', '078413620', '07841362045', '1234567890'] as $badPhone) {
            $this->actingAs($receptionist)->postJson('/api/v1/patients', [
                'first_name' => 'Bad',
                'last_name' => 'Phone',
                'date_of_birth' => '1992-03-12',
                'gender' => 'female',
                'phone' => $badPhone,
            ])->assertStatus(422)->assertJsonValidationErrors('phone');
        }
    }

    public function test_accountant_sees_limited_patient_fields_and_gets_403_on_histories(): void
    {
        $dentist = User::where('role', Role::Dentist)->firstOrFail();
        $accountant = User::where('role', Role::Accountant)->firstOrFail();

        $patient = Patient::create([
            'patient_number' => 'TD-000201',
            'first_name' => 'David',
            'last_name' => 'Okello',
            'date_of_birth' => '1986-07-24',
            'gender' => 'male',
            'phone' => '+256 701 442 890',
            'registered_by' => $dentist->id,
        ]);

        $this->actingAs($dentist)->putJson("/api/v1/patients/{$patient->id}/medical-history", [
            'allergies' => 'Penicillin',
            'chronic_conditions' => 'Asthma',
            'is_pregnant' => false,
            'smoker' => false,
        ])->assertOk();

        // Dentist sees allergies & medical_history
        $this->actingAs($dentist)->getJson("/api/v1/patients/{$patient->id}")
            ->assertOk()
            ->assertJsonPath('data.allergies', 'Penicillin')
            ->assertJsonPath('data.medical_history.allergies', 'Penicillin');

        // Accountant cannot see allergies or medical_history in detail
        $accRes = $this->actingAs($accountant)->getJson("/api/v1/patients/{$patient->id}")
            ->assertOk();
        $this->assertArrayNotHasKey('allergies', $accRes->json('data'));
        $this->assertArrayNotHasKey('medical_history', $accRes->json('data'));

        // Accountant gets 403 on clinical history endpoints
        $this->actingAs($accountant)->getJson("/api/v1/patients/{$patient->id}/medical-history")
            ->assertForbidden();
        $this->actingAs($accountant)->getJson("/api/v1/patients/{$patient->id}/dental-history")
            ->assertForbidden();

        // Receptionist also cannot see or edit medical/dental history (doctor/dentist responsibility)
        $receptionist = User::where('role', Role::Receptionist)->firstOrFail();
        $recRes = $this->actingAs($receptionist)->getJson("/api/v1/patients/{$patient->id}")
            ->assertOk();
        $this->assertArrayNotHasKey('allergies', $recRes->json('data'));
        $this->assertArrayNotHasKey('medical_history', $recRes->json('data'));
        $this->assertArrayNotHasKey('dental_history', $recRes->json('data'));
        $this->actingAs($receptionist)->getJson("/api/v1/patients/{$patient->id}/medical-history")
            ->assertForbidden();
        $this->actingAs($receptionist)->putJson("/api/v1/patients/{$patient->id}/medical-history", [
            'allergies' => 'Latex',
        ])->assertForbidden();
        $this->actingAs($receptionist)->getJson("/api/v1/patients/{$patient->id}/dental-history")
            ->assertForbidden();

        // Medical history update was audited
        $this->assertTrue(
            AuditLog::where('auditable_type', 'MedicalHistory')->where('action', 'created')->exists()
        );
    }

    public function test_appointment_overlap_returns_409_with_next_free_slot_and_dentist_own_edit_rule(): void
    {
        $receptionist = User::where('role', Role::Receptionist)->firstOrFail();
        $dentist1 = User::where('role', Role::Dentist)->where('is_active', true)->firstOrFail();
        $dentist2 = User::create([
            'name' => 'Dr. Kato Ivan',
            'email' => 'ivan.kato@trustdental.ug',
            'phone' => '+256 772 999 001',
            'role' => Role::Dentist,
            'is_active' => true,
            'password' => Hash::make('Password123!'),
        ]);

        $patient = Patient::create([
            'patient_number' => 'TD-000301',
            'first_name' => 'Joseph',
            'last_name' => 'Mukasa',
            'date_of_birth' => '1998-11-05',
            'gender' => 'male',
            'phone' => '+256 752 889 110',
            'registered_by' => $receptionist->id,
        ]);

        $date = now()->addDay()->format('Y-m-d');

        // Book 09:00 - 09:45 for dentist1
        $first = $this->actingAs($receptionist)->postJson('/api/v1/appointments', [
            'patient_id' => $patient->id,
            'dentist_id' => $dentist1->id,
            'starts_at' => "{$date}T09:00:00+03:00",
            'ends_at' => "{$date}T09:45:00+03:00",
            'reason' => 'Root canal',
        ]);
        $first->assertCreated();
        $apptId = $first->json('data.id');

        // Overlapping booking 09:15 - 09:45 for same dentist => 409 + next_free_slot
        $conflict = $this->actingAs($receptionist)->postJson('/api/v1/appointments', [
            'patient_id' => $patient->id,
            'dentist_id' => $dentist1->id,
            'starts_at' => "{$date}T09:15:00+03:00",
            'ends_at' => "{$date}T09:45:00+03:00",
            'reason' => 'Scaling',
        ]);
        $conflict->assertStatus(409)
            ->assertJsonStructure(['message', 'errors', 'next_free_slot' => ['starts_at', 'ends_at']]);

        // Dentist2 cannot update Dentist1's appointment (403)
        $this->actingAs($dentist2)->patchJson("/api/v1/appointments/{$apptId}/status", [
            'status' => 'checked_in',
        ])->assertForbidden();

        // Dentist1 cannot set in_progress directly any more: use the visit actions
        $this->actingAs($dentist1)->patchJson("/api/v1/appointments/{$apptId}/status", [
            'status' => 'in_progress',
        ])->assertStatus(409);

        // Dentist1 CAN update their own appointment status (confirm)
        $this->actingAs($dentist1)->patchJson("/api/v1/appointments/{$apptId}/status", [
            'status' => 'confirmed',
        ])->assertOk()->assertJsonPath('data.status', 'confirmed');

        // Cancelled appointment no longer blocks the slot
        $this->actingAs($receptionist)->patchJson("/api/v1/appointments/{$apptId}/status", [
            'status' => 'cancelled',
        ])->assertOk();

        $this->actingAs($receptionist)->postJson('/api/v1/appointments', [
            'patient_id' => $patient->id,
            'dentist_id' => $dentist1->id,
            'starts_at' => "{$date}T09:15:00+03:00",
            'ends_at' => "{$date}T09:45:00+03:00",
            'reason' => 'Scaling',
        ])->assertCreated();
    }
}
