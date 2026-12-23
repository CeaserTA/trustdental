<?php

namespace Tests\Feature;

use App\Enums\Role;
use App\Models\Appointment;
use App\Models\Invoice;
use App\Models\Patient;
use App\Models\Payment;
use App\Models\Service;
use App\Models\Setting;
use App\Models\TreatmentPlan;
use App\Models\TreatmentPlanItem;
use App\Models\User;
use App\Models\Visit;
use App\Services\AppointmentService;
use Carbon\CarbonImmutable;
use Database\Seeders\WebsiteContentSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class BillingDatesAndPlanGuardsTest extends TestCase
{
    use RefreshDatabase;

    private User $admin;
    private User $receptionist;
    private User $dentist;
    private User $accountant;
    private Patient $patient;
    private Service $service;

    protected function setUp(): void
    {
        parent::setUp();

        date_default_timezone_set('UTC');
        $this->seed(WebsiteContentSeeder::class);

        $this->admin = User::factory()->create(['role' => Role::Admin, 'is_active' => true]);
        $this->receptionist = User::factory()->create(['role' => Role::Receptionist, 'is_active' => true]);
        $this->dentist = User::factory()->create(['role' => Role::Dentist, 'is_active' => true]);
        $this->accountant = User::factory()->create(['role' => Role::Accountant, 'is_active' => true]);

        $this->patient = Patient::create([
            'patient_number' => 'TD-000901',
            'first_name' => 'Faith',
            'last_name' => 'Achieng',
            'date_of_birth' => '1991-08-20',
            'gender' => 'female',
            'phone' => '+256772333444',
            'registered_by' => $this->admin->id,
        ]);

        $this->service = Service::create([
            'code' => 'FILL-99',
            'name' => 'Composite Filling',
            'category' => 'Restorative',
            'default_price' => 150000,
            'is_active' => true,
        ]);
    }

    public function test_invoice_due_date_defaults_to_kampala_today_plus_setting_at_2330_and_0030(): void
    {
        Sanctum::actingAs($this->receptionist);

        // 23:30 Kampala on 2027-01-14 (20:30 UTC same day) -> default 14 days = 2027-01-28
        $this->travelTo(CarbonImmutable::parse('2027-01-14T23:30:00+03:00'));

        $res1 = $this->postJson('/api/v1/invoices', [
            'patient_id' => $this->patient->id,
            'items' => [
                ['service_id' => $this->service->id, 'description' => 'Composite Filling', 'quantity' => 1, 'unit_price' => 150000],
            ],
        ])->assertCreated();

        $this->assertSame('2027-01-28', $res1->json('data.due_date'));

        // 00:30 Kampala on 2027-01-15 (21:30 UTC on 2027-01-14!) -> default 14 days = 2027-01-29 (NOT Jan 28)
        $this->travelTo(CarbonImmutable::parse('2027-01-15T00:30:00+03:00'));

        $res2 = $this->postJson('/api/v1/invoices', [
            'patient_id' => $this->patient->id,
            'items' => [
                ['service_id' => $this->service->id, 'description' => 'Composite Filling', 'quantity' => 1, 'unit_price' => 150000],
            ],
        ])->assertCreated();

        $this->assertSame('2027-01-29', $res2->json('data.due_date'));

        // Admin updates invoice_due_days to 7 -> due_date becomes 2027-01-22
        Sanctum::actingAs($this->admin);
        $this->putJson('/api/v1/settings', ['invoice_due_days' => 7])->assertOk()
            ->assertJsonPath('data.invoice_due_days', 7);

        $res3 = $this->postJson('/api/v1/invoices', [
            'patient_id' => $this->patient->id,
            'items' => [
                ['service_id' => $this->service->id, 'description' => 'Composite Filling', 'quantity' => 1, 'unit_price' => 150000],
            ],
        ])->assertCreated();

        $this->assertSame('2027-01-22', $res3->json('data.due_date'));
    }

    public function test_invoice_persists_visit_id_and_insurance_provider_name(): void
    {
        $this->travelTo(CarbonImmutable::parse('2027-01-15T10:00:00+03:00'));
        $visit = Visit::create([
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentist->id,
            'visited_at' => now(),
            'chief_complaint' => 'Toothache',
            'diagnosis' => 'Caries',
            'treatment_notes' => 'Filling done',
        ]);

        Sanctum::actingAs($this->receptionist);
        $res = $this->postJson('/api/v1/invoices', [
            'patient_id' => $this->patient->id,
            'visit_id' => $visit->id,
            'insurance_amount' => 100000,
            'insurance_provider_name' => 'AAR Health Services',
            'items' => [
                ['service_id' => $this->service->id, 'description' => 'Composite Filling', 'quantity' => 1, 'unit_price' => 150000],
            ],
        ])->assertCreated();

        $this->assertSame($visit->id, $res->json('data.visit_id'));
        $this->assertSame('AAR Health Services', $res->json('data.insurance_provider_name'));
    }

    public function test_dashboards_count_kampala_today_at_0030_and_2330_correctly(): void
    {
        // Create an appointment on 2027-01-15 (Kampala wall time)
        Appointment::create([
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentist->id,
            'starts_at' => AppointmentService::calendarInput('2027-01-15T09:00:00+03:00'),
            'ends_at' => AppointmentService::calendarInput('2027-01-15T09:30:00+03:00'),
            'status' => 'confirmed',
            'reason' => 'Morning check-up',
            'created_by' => $this->admin->id,
        ]);

        // Invoice + two payments:
        // Payment A at 2027-01-14 23:30 Kampala (= 2027-01-14 20:30 UTC) -> belongs to Jan 14 Kampala, NOT Jan 15
        // Payment B at 2027-01-15 00:15 Kampala (= 2027-01-14 21:15 UTC) -> belongs to Jan 15 Kampala!
        $invoice = Invoice::create([
            'invoice_number' => 'INV-000501',
            'patient_id' => $this->patient->id,
            'issued_at' => CarbonImmutable::parse('2027-01-14 10:00:00', 'UTC'),
            'due_date' => '2027-01-28',
            'subtotal' => 200000,
            'total' => 200000,
            'amount_paid' => 120000,
            'balance' => 80000,
            'status' => 'partially_paid',
            'created_by' => $this->admin->id,
        ]);

        Payment::create([
            'receipt_number' => 'RCP-000501',
            'invoice_id' => $invoice->id,
            'patient_id' => $this->patient->id,
            'amount' => 50000,
            'method' => 'cash',
            'paid_at' => CarbonImmutable::parse('2027-01-14T23:30:00+03:00')->setTimezone('UTC'),
            'received_by' => $this->receptionist->id,
        ]);

        Payment::create([
            'receipt_number' => 'RCP-000502',
            'invoice_id' => $invoice->id,
            'patient_id' => $this->patient->id,
            'amount' => 70000,
            'method' => 'mobile_money',
            'paid_at' => CarbonImmutable::parse('2027-01-15T00:15:00+03:00')->setTimezone('UTC'),
            'received_by' => $this->receptionist->id,
        ]);

        // Freeze at 2027-01-15 00:30 Kampala (= 2027-01-14 21:30 UTC)
        $this->travelTo(CarbonImmutable::parse('2027-01-15T00:30:00+03:00'));

        Sanctum::actingAs($this->admin);
        $this->getJson('/api/v1/dashboards/admin')
            ->assertOk()
            ->assertJsonPath('data.todays_appointments_count', 1)
            ->assertJsonPath('data.todays_revenue', 70000);

        Sanctum::actingAs($this->dentist);
        $this->getJson('/api/v1/dashboards/dentist')
            ->assertOk()
            ->assertJsonPath('data.todays_queue_count', 1);

        Sanctum::actingAs($this->receptionist);
        $this->getJson('/api/v1/dashboards/receptionist')
            ->assertOk()
            ->assertJsonPath('data.todays_appointments_count', 1);

        Sanctum::actingAs($this->accountant);
        $this->getJson('/api/v1/dashboards/accountant')
            ->assertOk()
            ->assertJsonPath('data.todays_income', 70000);

        // Now freeze at 2027-01-14 23:45 Kampala (= 2027-01-14 20:45 UTC):
        // Payment A (23:30 Kampala) must count on Jan 14, and Payment B (00:15 Jan 15) must NOT!
        $this->travelTo(CarbonImmutable::parse('2027-01-14T23:45:00+03:00'));
        Sanctum::actingAs($this->admin);
        $this->getJson('/api/v1/dashboards/admin')
            ->assertOk()
            ->assertJsonPath('data.todays_appointments_count', 0)
            ->assertJsonPath('data.todays_revenue', 50000);
    }

    public function test_billed_plan_item_cannot_be_cancelled_and_cancelled_item_cannot_be_completed(): void
    {
        $plan = TreatmentPlan::create([
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentist->id,
            'title' => 'Restorative Plan',
            'status' => 'proposed',
        ]);

        $itemToBill = TreatmentPlanItem::create([
            'treatment_plan_id' => $plan->id,
            'service_id' => $this->service->id,
            'description' => 'Composite Filling',
            'quantity' => 1,
            'unit_price' => 150000,
            'status' => 'planned',
        ]);

        $itemToCancel = TreatmentPlanItem::create([
            'treatment_plan_id' => $plan->id,
            'service_id' => $this->service->id,
            'description' => 'Scaling',
            'quantity' => 1,
            'unit_price' => 100000,
            'status' => 'planned',
        ]);

        Sanctum::actingAs($this->dentist);

        // Active with_doctor visit required to complete a planned procedure
        \App\Models\Visit::create([
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentist->id,
            'status' => \App\Models\Visit::STATUS_WITH_DOCTOR,
            'source' => 'walk_in',
            'visited_at' => now(),
            'checked_in_at' => now(),
            'started_at' => now(),
            'chief_complaint' => 'Restorative visit',
        ]);

        // Normal complete works
        $this->patchJson("/api/v1/treatment-plan-items/{$itemToBill->id}/complete")
            ->assertOk()
            ->assertJsonPath('data.status', 'completed');

        // Completing an already completed item is a harmless no-op
        $this->patchJson("/api/v1/treatment-plan-items/{$itemToBill->id}/complete")
            ->assertOk()
            ->assertJsonPath('data.status', 'completed');

        // Bill the completed item
        Sanctum::actingAs($this->receptionist);
        $invRes = $this->postJson('/api/v1/invoices', [
            'patient_id' => $this->patient->id,
            'items' => [
                [
                    'service_id' => $this->service->id,
                    'treatment_plan_item_id' => $itemToBill->id,
                    'description' => 'Composite Filling',
                    'quantity' => 1,
                    'unit_price' => 150000,
                ],
            ],
        ])->assertCreated();

        $invNumber = $invRes->json('data.invoice_number');

        // Cancelling the billed item returns 409 and changes nothing
        Sanctum::actingAs($this->dentist);
        $this->patchJson("/api/v1/treatment-plan-items/{$itemToBill->id}/cancel")
            ->assertStatus(409)
            ->assertJsonPath(
                'message',
                "This procedure has already been billed on invoice {$invNumber} and cannot be cancelled."
            );

        $this->assertSame('completed', $itemToBill->fresh()->status);

        // Normal cancel of unbilled planned item works
        $this->patchJson("/api/v1/treatment-plan-items/{$itemToCancel->id}/cancel")
            ->assertOk()
            ->assertJsonPath('data.status', 'cancelled');

        // Completing a cancelled item returns 409 and changes nothing
        $this->patchJson("/api/v1/treatment-plan-items/{$itemToCancel->id}/complete")
            ->assertStatus(409)
            ->assertJsonPath(
                'message',
                'This procedure was cancelled. Reopen it before completing it.'
            );

        $this->assertSame('cancelled', $itemToCancel->fresh()->status);
    }
}
