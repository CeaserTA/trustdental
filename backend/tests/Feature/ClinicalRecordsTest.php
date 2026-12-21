<?php

namespace Tests\Feature;

use App\Enums\Role;
use App\Models\AuditLog;
use App\Models\Patient;
use App\Models\Service;
use App\Models\User;
use Database\Seeders\UserSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class ClinicalRecordsTest extends TestCase
{
    use RefreshDatabase;

    private Patient $patient;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(UserSeeder::class);

        $receptionist = User::where('role', Role::Receptionist)->firstOrFail();
        $this->patient = Patient::create([
            'patient_number' => 'TD-000501',
            'first_name' => 'Grace',
            'last_name' => 'Namukasa',
            'date_of_birth' => '1992-03-12',
            'gender' => 'female',
            'phone' => '+256 772 123 456',
            'registered_by' => $receptionist->id,
        ]);
    }

    public function test_dentist_can_record_visit_and_manage_treatment_plan_while_accountant_gets_403(): void
    {
        $dentist = User::where('role', Role::Dentist)->where('is_active', true)->firstOrFail();
        $accountant = User::where('role', Role::Accountant)->firstOrFail();
        $service = Service::create([
            'code' => 'COMPOSITE',
            'name' => 'Composite Filling',
            'category' => 'Restorative',
            'default_price' => 150000,
        ]);

        // Manual visit creation is blocked for Dentist: visits start from check-in.
        $this->actingAs($dentist)->postJson("/api/v1/patients/{$this->patient->id}/visits", [
            'visited_at' => now()->toIso8601String(),
            'chief_complaint' => 'x', 'diagnosis' => 'y', 'treatment_notes' => 'z',
        ])->assertStatus(409);

        $visit = \App\Models\Visit::create([
            'patient_id' => $this->patient->id,
            'dentist_id' => $dentist->id,
            'status' => 'with_doctor',
            'source' => 'walk_in',
            'visited_at' => now(),
            'checked_in_at' => now(),
            'started_at' => now(),
            'chief_complaint' => 'Toothache on lower molar',
        ]);
        $visitRes = $this->actingAs($dentist)->putJson("/api/v1/visits/{$visit->id}", [
            'diagnosis' => 'Deep caries Tooth 36',
            'treatment_notes' => 'Excavated caries and placed composite filling.',
            'teeth_treated' => '36',
        ]);
        $visitRes->assertOk();
        $visitId = $visit->id;

        $planRes = $this->actingAs($dentist)->postJson("/api/v1/patients/{$this->patient->id}/treatment-plans", [
            'title' => 'Restorative Plan',
            'items' => [
                [
                    'tooth_number' => '36',
                    'service_id' => $service->id,
                    'description' => 'Composite Filling',
                    'quantity' => 1,
                    'unit_price' => 1,
                ],
            ],
        ]);
        $planRes->assertCreated()->assertJsonMissingPath('data.items.0.unit_price');
        $itemId = $planRes->json('data.items.0.id');
        $this->assertDatabaseHas('treatment_plan_items', ['id' => $itemId, 'unit_price' => 150000]);

        // Completing the item attaches visit_id and marks plan completed
        $this->actingAs($dentist)->patchJson("/api/v1/treatment-plan-items/{$itemId}/complete", [
            'visit_id' => $visitId,
        ])->assertOk()
            ->assertJsonPath('data.status', 'completed')
            ->assertJsonPath('data.visit_id', $visitId);

        // Accountant gets 403 on visits and treatment plans
        $this->actingAs($accountant)->getJson("/api/v1/patients/{$this->patient->id}/visits")->assertForbidden();
        $this->actingAs($accountant)->getJson("/api/v1/patients/{$this->patient->id}/treatment-plans")->assertForbidden();
    }

    public function test_private_file_upload_role_rules_and_audited_download(): void
    {
        Storage::fake('local');

        $dentist = User::where('role', Role::Dentist)->where('is_active', true)->firstOrFail();
        $receptionist = User::where('role', Role::Receptionist)->firstOrFail();
        $accountant = User::where('role', Role::Accountant)->firstOrFail();

        // Receptionist cannot upload clinical xray (403)
        $this->actingAs($receptionist)->post("/api/v1/patients/{$this->patient->id}/files", [
            'file' => UploadedFile::fake()->image('xray.png', 200, 200),
            'category' => 'xray',
        ], ['Accept' => 'application/json'])->assertForbidden();

        // Receptionist CAN upload consent PDF
        $consentRes = $this->actingAs($receptionist)->post("/api/v1/patients/{$this->patient->id}/files", [
            'file' => UploadedFile::fake()->create('consent.pdf', 120, 'application/pdf'),
            'category' => 'consent',
            'description' => 'Signed extraction consent form',
        ], ['Accept' => 'application/json']);
        $consentRes->assertCreated();

        // Dentist uploads xray PNG
        $xrayRes = $this->actingAs($dentist)->post("/api/v1/patients/{$this->patient->id}/files", [
            'file' => UploadedFile::fake()->image('tooth14.png', 400, 400),
            'category' => 'xray',
            'description' => 'Periapical X-ray Tooth 14',
        ], ['Accept' => 'application/json']);
        $xrayRes->assertCreated();
        $fileId = $xrayRes->json('data.id');

        // Unauthenticated download => 401
        $this->app['auth']->forgetGuards();
        $this->getJson("/api/v1/files/{$fileId}/download")->assertUnauthorized();

        // Accountant download & list => 403
        $this->actingAs($accountant)->getJson("/api/v1/patients/{$this->patient->id}/files")->assertForbidden();
        $this->actingAs($accountant)->getJson("/api/v1/files/{$fileId}/download")->assertForbidden();

        // Dentist download => 200 + creates AuditLog entry
        $this->actingAs($dentist)->get("/api/v1/files/{$fileId}/download")->assertOk();
        $this->assertTrue(
            AuditLog::where('action', 'downloaded')
                ->where('auditable_type', 'PatientFile')
                ->where('auditable_id', $fileId)
                ->exists()
        );
    }
}
