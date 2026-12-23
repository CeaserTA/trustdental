<?php

namespace Tests\Feature;

use App\Enums\Role;
use App\Models\AuditLog;
use App\Models\Invoice;
use App\Models\MedicalHistory;
use App\Models\Patient;
use App\Models\Prescription;
use App\Models\PrescriptionItem;
use App\Models\Service;
use App\Models\Setting;
use App\Models\TreatmentPlan;
use App\Models\TreatmentPlanItem;
use App\Models\User;
use App\Models\Visit;
use App\Models\VisitService;
use Carbon\CarbonImmutable;
use Database\Seeders\BillingSeeder;
use Database\Seeders\WebsiteContentSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class DoctorWorkspaceTest extends TestCase
{
    use RefreshDatabase;

    private User $admin;
    private User $reception;
    private User $dentist;
    private User $dentist2;
    private User $accountant;
    private Patient $patient;
    private Visit $visit;
    private Service $consService;
    private Service $fillingService;
    private Service $scalingService;
    private Service $amoxMed;
    private Service $paraMed;

    protected function setUp(): void
    {
        parent::setUp();
        date_default_timezone_set('UTC');

        $this->seed(WebsiteContentSeeder::class);
        $this->seed(BillingSeeder::class);

        $this->consService = Service::where('code', 'CONS-01')->firstOrFail();
        $this->fillingService = Service::where('code', 'FILL-01')->firstOrFail();
        $this->scalingService = Service::where('code', 'SCAL-01')->firstOrFail();
        $this->amoxMed = Service::where('code', 'MED-01')->firstOrFail();
        $this->paraMed = Service::where('code', 'MED-02')->firstOrFail();

        Setting::updateOrCreate(['key' => 'consultation_service_id'], ['value' => (string) $this->consService->id]);

        $this->admin = User::factory()->create(['name' => 'Admin User', 'role' => Role::Admin, 'is_active' => true]);
        $this->reception = User::factory()->create(['name' => 'Reception User', 'role' => Role::Receptionist, 'is_active' => true]);
        $this->accountant = User::factory()->create(['name' => 'Accountant User', 'role' => Role::Accountant, 'is_active' => true]);
        $this->dentist = User::factory()->create(['name' => 'Dr. Ruth', 'role' => Role::Dentist, 'is_active' => true]);
        $this->dentist2 = User::factory()->create(['name' => 'Dr. Paul', 'role' => Role::Dentist, 'is_active' => true]);

        $this->patient = Patient::create([
            'patient_number' => 'TD-000901',
            'first_name' => 'Sarah',
            'last_name' => 'Achieng',
            'date_of_birth' => '1994-06-10',
            'gender' => 'female',
            'phone' => '+256772555666',
            'registered_by' => $this->admin->id,
        ]);

        MedicalHistory::create([
            'patient_id' => $this->patient->id,
            'allergies' => 'Penicillin, Amoxicillin',
            'chronic_conditions' => 'Mild asthma',
            'updated_by' => $this->dentist->id,
        ]);

        $this->visit = Visit::create([
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentist->id,
            'status' => Visit::STATUS_WITH_DOCTOR,
            'consultation_required' => false,
            'consultation_cleared_via' => Visit::CLEARED_NOT_REQUIRED,
            'source' => Visit::SOURCE_WALK_IN,
            'visited_at' => now(),
            'checked_in_at' => now(),
            'started_at' => now(),
            'chief_complaint' => 'Pain on lower molar',
        ]);
    }

    private function freeze(string $kampala): void
    {
        $this->travelTo(CarbonImmutable::parse($kampala));
    }

    public function test_role_permissions_price_copying_type_guards_and_fdi_tooth_validation(): void
    {
        $this->freeze('2027-01-12T10:00:00+03:00');

        // Accountant gets 403 on all clinical workspace endpoints
        Sanctum::actingAs($this->accountant);
        $this->getJson("/api/v1/visits/{$this->visit->id}/services")->assertForbidden();
        $this->getJson("/api/v1/visits/{$this->visit->id}/prescription")->assertForbidden();
        $this->postJson("/api/v1/visits/{$this->visit->id}/services", ['service_id' => $this->fillingService->id])->assertForbidden();

        // Receptionist can view but not mutate
        Sanctum::actingAs($this->reception);
        $this->getJson("/api/v1/visits/{$this->visit->id}/services")->assertOk();
        $this->getJson("/api/v1/visits/{$this->visit->id}/prescription")->assertOk();
        $this->postJson("/api/v1/visits/{$this->visit->id}/services", ['service_id' => $this->fillingService->id])->assertForbidden();

        // Unassigned dentist gets 403
        Sanctum::actingAs($this->dentist2);
        $this->postJson("/api/v1/visits/{$this->visit->id}/services", ['service_id' => $this->fillingService->id])->assertForbidden();

        // Assigned dentist cannot add consultation item or medicine as performed service
        Sanctum::actingAs($this->dentist);
        $this->postJson("/api/v1/visits/{$this->visit->id}/services", [
            'service_id' => $this->consService->id,
        ])->assertStatus(422);
        $this->postJson("/api/v1/visits/{$this->visit->id}/services", [
            'service_id' => $this->amoxMed->id,
        ])->assertStatus(422);

        // Invalid FDI tooth numbers rejected; valid FDI accepted
        foreach (['19', '20', '49', '56', '99', 'UL6'] as $badTooth) {
            $this->postJson("/api/v1/visits/{$this->visit->id}/services", [
                'service_id' => $this->fillingService->id,
                'tooth_number' => $badTooth,
            ])->assertStatus(422);
        }

        // Valid add copies price (150,000) and ignores later price changes
        $addRes = $this->postJson("/api/v1/visits/{$this->visit->id}/services", [
            'service_id' => $this->fillingService->id,
            'tooth_number' => '36',
            'quantity' => 2,
            'unit_price' => 1, // ignored; copied from catalog
        ])->assertCreated();
        $addRes->assertJsonPath('data.unit_price', 150000)
            ->assertJsonPath('data.line_total', 300000)
            ->assertJsonPath('data.tooth_number', '36');

        $vsId = $addRes->json('data.id');
        $this->fillingService->update(['default_price' => 220000]);
        $this->assertSame(150000, VisitService::findOrFail($vsId)->unit_price);

        // Update quantity & tooth (valid primary FDI 55)
        $this->putJson("/api/v1/visits/{$this->visit->id}/services/{$vsId}", [
            'quantity' => 1,
            'tooth_number' => '55',
        ])->assertOk()
            ->assertJsonPath('data.quantity', 1)
            ->assertJsonPath('data.tooth_number', '55')
            ->assertJsonPath('data.line_total', 150000);

        $this->assertDatabaseHas('audit_logs', ['action' => 'visit_service_created', 'auditable_id' => $vsId]);
        $this->assertDatabaseHas('audit_logs', ['action' => 'visit_service_updated', 'auditable_id' => $vsId]);

        // Delete works while unbilled
        $this->deleteJson("/api/v1/visits/{$this->visit->id}/services/{$vsId}")->assertOk();
        $this->assertSoftDeleted('visit_services', ['id' => $vsId]);
    }

    public function test_plan_item_completion_sync_idempotency_cancellation_and_is_billed(): void
    {
        $this->freeze('2027-01-12T10:00:00+03:00');
        Sanctum::actingAs($this->dentist);

        $plan = TreatmentPlan::create([
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentist->id,
            'title' => 'Restorative Plan',
            'status' => 'accepted',
        ]);
        $item1 = TreatmentPlanItem::create([
            'treatment_plan_id' => $plan->id,
            'service_id' => $this->fillingService->id,
            'tooth_number' => '16',
            'description' => 'Composite Tooth Filling',
            'quantity' => 1,
            'unit_price' => 150000,
            'status' => 'planned',
        ]);
        $item2 = TreatmentPlanItem::create([
            'treatment_plan_id' => $plan->id,
            'service_id' => $this->scalingService->id,
            'description' => 'Scaling & Polishing',
            'quantity' => 1,
            'unit_price' => 120000,
            'status' => 'planned',
        ]);

        // Completing via existing endpoint creates exactly ONE visit_service (idempotent on repeat)
        $this->patchJson("/api/v1/treatment-plan-items/{$item1->id}/complete")->assertOk();
        $this->patchJson("/api/v1/treatment-plan-items/{$item1->id}/complete")->assertOk();
        $this->postJson("/api/v1/visits/{$this->visit->id}/services/from-plan-item", [
            'treatment_plan_item_id' => $item1->id,
        ])->assertCreated();

        $this->assertSame(1, VisitService::where('treatment_plan_item_id', $item1->id)->count());
        $vs1 = VisitService::where('treatment_plan_item_id', $item1->id)->firstOrFail();
        $this->assertFalse($vs1->isBilled());

        // Cancelling a completed unbilled item while visit is with_doctor removes the VisitService
        $this->patchJson("/api/v1/treatment-plan-items/{$item1->id}/cancel")->assertOk();
        $this->assertSame(0, VisitService::where('visit_id', $this->visit->id)->count());

        // From-plan-item endpoint completes item2 and creates VisitService
        $vs2Id = $this->postJson("/api/v1/visits/{$this->visit->id}/services/from-plan-item", [
            'treatment_plan_item_id' => $item2->id,
        ])->assertCreated()->json('data.id');
        $this->assertSame('completed', $item2->fresh()->status);

        // Billing the treatment plan item via legacy manual invoice makes VisitService::isBilled() === true
        Sanctum::actingAs($this->reception);
        $invId = $this->postJson('/api/v1/invoices', [
            'patient_id' => $this->patient->id,
            'items' => [[
                'service_id' => $this->scalingService->id,
                'treatment_plan_item_id' => $item2->id,
                'description' => 'Scaling & Polishing',
                'quantity' => 1,
                'unit_price' => 120000,
            ]],
        ])->assertCreated()->json('data.id');

        $vs2 = VisitService::findOrFail($vs2Id);
        $this->assertNull($vs2->billed_invoice_id);
        $this->assertSame($invId, $item2->fresh()->billed_invoice_id);
        $this->assertTrue($vs2->isBilled());

        // Cannot modify or remove a billed VisitService
        Sanctum::actingAs($this->dentist);
        $this->deleteJson("/api/v1/visits/{$this->visit->id}/services/{$vs2Id}")->assertStatus(409);
    }

    public function test_prescription_free_text_out_of_stock_allergy_warning_and_pdf(): void
    {
        $this->freeze('2027-01-12T10:30:00+03:00');
        Sanctum::actingAs($this->dentist);

        // 1. Free-text medicine forces supplied_by_clinic=false and unit_price=0
        $freeRes = $this->postJson("/api/v1/visits/{$this->visit->id}/prescription/items", [
            'medicine_name' => 'Custom Herbal Rinse',
            'strength' => '100ml',
            'unit' => 'bottle',
            'dose' => '10ml',
            'frequency' => '2 times a day',
            'duration_days' => 5,
            'quantity' => 1,
            'supplied_by_clinic' => true, // forced false
        ])->assertCreated();
        $freeRes->assertJsonPath('data.supplied_by_clinic', false)
            ->assertJsonPath('data.unit_price', 0)
            ->assertJsonPath('data.line_total', 0)
            ->assertJsonPath('allergy_warning', false);

        // 2. Out-of-stock medicine warns and defaults supplied_by_clinic to false, but dentist can override to true
        $this->paraMed->update(['out_of_stock' => true]);
        $oosDefault = $this->postJson("/api/v1/visits/{$this->visit->id}/prescription/items", [
            'service_id' => $this->paraMed->id,
            'dose' => '2 tablets',
            'frequency' => '3 times a day',
            'duration_days' => 3,
            'quantity' => 18,
        ])->assertCreated();
        $oosDefault->assertJsonPath('out_of_stock_warning', true)
            ->assertJsonPath('data.supplied_by_clinic', false)
            ->assertJsonPath('data.unit_price', 0);

        $oosOverride = $this->postJson("/api/v1/visits/{$this->visit->id}/prescription/items", [
            'service_id' => $this->paraMed->id,
            'dose' => '2 tablets',
            'frequency' => '3 times a day',
            'duration_days' => 3,
            'quantity' => 10,
            'supplied_by_clinic' => true,
        ])->assertCreated();
        $oosOverride->assertJsonPath('out_of_stock_warning', true)
            ->assertJsonPath('data.supplied_by_clinic', true)
            ->assertJsonPath('data.unit_price', 500)
            ->assertJsonPath('data.line_total', 5000);

        // 3. Soft allergy warning (Amoxicillin matches patient's allergies "Penicillin, Amoxicillin")
        $allergyRes = $this->postJson("/api/v1/visits/{$this->visit->id}/prescription/items", [
            'service_id' => $this->amoxMed->id,
            'dose' => '1 capsule',
            'frequency' => '3 times a day',
            'duration_days' => 5,
            'quantity' => 15,
            'acknowledge_allergy' => true,
        ])->assertCreated();
        $allergyRes->assertJsonPath('allergy_warning', true)
            ->assertJsonPath('data.supplied_by_clinic', true)
            ->assertJsonPath('data.unit_price', 1000)
            ->assertJsonPath('data.line_total', 15000);
        $this->assertDatabaseHas('audit_logs', [
            'action' => 'allergy_warning_acknowledged',
            'auditable_id' => $allergyRes->json('data.id'),
        ]);

        // Update prescription notes
        $this->putJson("/api/v1/visits/{$this->visit->id}/prescription", [
            'notes' => 'Take after meals and avoid cold drinks.',
        ])->assertOk()->assertJsonPath('data.notes', 'Take after meals and avoid cold drinks.');

        $prescription = Prescription::where('visit_id', $this->visit->id)->firstOrFail();

        // 4. Prescription PDF roles, printed_at, audit log, and rendered content
        Sanctum::actingAs($this->accountant);
        $this->get("/api/v1/prescriptions/{$prescription->id}/pdf")->assertForbidden();
        Sanctum::actingAs($this->dentist2);
        $this->get("/api/v1/prescriptions/{$prescription->id}/pdf")->assertForbidden();

        foreach ([$this->dentist, $this->reception, $this->admin] as $allowedUser) {
            Sanctum::actingAs($allowedUser);
            $pdfRes = $this->get("/api/v1/prescriptions/{$prescription->id}/pdf");
            $pdfRes->assertOk();
            $this->assertStringContainsString('application/pdf', (string) $pdfRes->headers->get('Content-Type'));
        }

        $this->assertNotNull($prescription->fresh()->printed_at);
        $this->assertSame(3, AuditLog::where('action', 'prescription_printed')->where('auditable_id', $prescription->id)->count());

        // Verify Blade template renders required elements
        $html = view('pdf.prescription', [
            'prescription' => $prescription->fresh(['patient', 'dentist', 'visit', 'items']),
            'clinic' => ['clinic_name' => 'Trust Dental', 'address' => 'Mbarara, Uganda', 'phone' => '+256 772 200 100'],
            'logoDataUri' => null,
            'printedAtKampala' => CarbonImmutable::parse('2027-01-12T10:30:00+03:00'),
            'patientAge' => 32,
        ])->render();
        $this->assertStringContainsString('Trust Dental', $html);
        $this->assertStringContainsString('Achieng Sarah', $html);
        $this->assertStringContainsString('TD-000901', $html);
        $this->assertStringContainsString('Amoxicillin', $html);
        $this->assertStringContainsString('Supplied by the clinic', $html);
        $this->assertStringContainsString('Take after meals', $html);
        $this->assertStringContainsString('Dr. Ruth', $html);
    }

    public function test_send_to_billing_requires_diagnosis_confirm_empty_and_locks_after_sending(): void
    {
        $this->freeze('2027-01-12T11:00:00+03:00');
        Sanctum::actingAs($this->dentist);

        // Missing diagnosis -> 422
        $this->postJson("/api/v1/visits/{$this->visit->id}/send-to-billing")
            ->assertStatus(422)
            ->assertJsonPath('message', 'Please record a diagnosis before sending to billing.');

        // Add diagnosis, still 0 services and 0 medicines -> 422 requiring confirm_empty
        $this->putJson("/api/v1/visits/{$this->visit->id}", [
            'diagnosis' => 'Mild gingivitis',
        ])->assertOk();
        $this->postJson("/api/v1/visits/{$this->visit->id}/send-to-billing")
            ->assertStatus(422)
            ->assertJsonPath('code', 'confirm_empty_required');

        // Add 1 service (150,000) + 1 clinic medicine (15 x 1,000 = 15,000) -> send succeeds with summary
        $this->postJson("/api/v1/visits/{$this->visit->id}/services", [
            'service_id' => $this->fillingService->id,
            'quantity' => 1,
        ])->assertCreated();
        $this->postJson("/api/v1/visits/{$this->visit->id}/prescription/items", [
            'service_id' => $this->amoxMed->id,
            'dose' => '1 capsule',
            'frequency' => '3 times a day',
            'quantity' => 15,
        ])->assertCreated();

        $sendRes = $this->postJson("/api/v1/visits/{$this->visit->id}/send-to-billing")->assertOk();
        $sendRes->assertJsonPath('data.status', Visit::STATUS_READY_FOR_BILLING)
            ->assertJsonPath('summary.services_count', 1)
            ->assertJsonPath('summary.services_total', 150000)
            ->assertJsonPath('summary.clinic_medicines_count', 1)
            ->assertJsonPath('summary.medicines_total', 15000)
            ->assertJsonPath('summary.estimated_total', 165000);

        // Locked after sending: Dentist gets 409
        $this->postJson("/api/v1/visits/{$this->visit->id}/services", [
            'service_id' => $this->scalingService->id,
        ])->assertStatus(409);

        // Admin blocked without edit_reason (422), allowed WITH edit_reason & audited
        Sanctum::actingAs($this->admin);
        $this->postJson("/api/v1/visits/{$this->visit->id}/services", [
            'service_id' => $this->scalingService->id,
        ])->assertStatus(422);

        $adminAdd = $this->postJson("/api/v1/visits/{$this->visit->id}/services", [
            'service_id' => $this->scalingService->id,
            'edit_reason' => 'Missed scaling performed during visit',
        ])->assertCreated();
        $this->assertDatabaseHas('audit_logs', [
            'action' => 'visit_workspace_admin_edit',
            'auditable_id' => $adminAdd->json('data.id'),
        ]);
    }

    public function test_services_price_list_stock_toggle_public_website_exclusion_and_seeder_idempotency(): void
    {
        // Backfill & seeded item_type counts
        $this->assertSame(Service::TYPE_CONSULTATION, $this->consService->fresh()->item_type);
        $this->assertFalse((bool) $this->consService->fresh()->show_on_website);
        $this->assertSame(10, Service::where('item_type', Service::TYPE_MEDICINE)->count());
        $this->assertSame(0, Service::where('item_type', Service::TYPE_MEDICINE)->where('show_on_website', true)->count());

        // Re-running BillingSeeder must NOT overwrite edited prices
        $this->amoxMed->update(['default_price' => 1750]);
        $this->seed(BillingSeeder::class);
        $this->assertSame(1750, $this->amoxMed->fresh()->default_price);

        // Admin/Accountant can create a medicine; show_on_website forced false
        Sanctum::actingAs($this->accountant);
        $medRes = $this->postJson('/api/v1/services', [
            'code' => 'MED-99',
            'name' => 'Azithromycin',
            'category' => 'Antibiotics',
            'item_type' => 'medicine',
            'strength' => '500mg',
            'unit' => 'tablet',
            'default_price' => 4000,
        ])->assertCreated();
        $medId = $medRes->json('data.id');
        $this->assertFalse((bool) Service::findOrFail($medId)->show_on_website);

        // Quick out-of-stock toggle: Receptionist/Accountant/Admin allowed, Dentist 403
        Sanctum::actingAs($this->dentist);
        $this->patchJson("/api/v1/services/{$medId}/out-of-stock", ['out_of_stock' => true])->assertForbidden();
        Sanctum::actingAs($this->reception);
        $this->patchJson("/api/v1/services/{$medId}/out-of-stock", ['out_of_stock' => true])
            ->assertOk()
            ->assertJsonPath('data.out_of_stock', true);

        // Public website never exposes medicines or consultation service
        $publicSite = $this->getJson('/api/v1/public/site')->assertOk();
        $publicServiceIds = collect($publicSite->json('services'))->pluck('id')->all();
        $this->assertNotContains($this->consService->id, $publicServiceIds);
        $this->assertNotContains($this->amoxMed->id, $publicServiceIds);
        $this->assertNotContains($medId, $publicServiceIds);

        // Public availability rejects medicine and consultation service
        $this->getJson("/api/v1/public/availability?service_id={$this->amoxMed->id}&date=2027-01-14")
            ->assertStatus(422);
        $this->getJson("/api/v1/public/availability?service_id={$this->consService->id}&date=2027-01-14")
            ->assertStatus(422);

        // Website admin cannot publish a medicine or consultation item
        Sanctum::actingAs($this->admin);
        $this->putJson("/api/v1/website/services/{$this->amoxMed->id}", [
            'public_name' => 'Amox',
            'public_description' => 'Antibiotic',
            'icon' => 'plus',
            'show_on_website' => true,
            'website_order' => 1,
        ])->assertStatus(422);
    }
}
