<?php

namespace Tests\Feature;

use App\Enums\Role;
use App\Models\Appointment;
use App\Models\AuditLog;
use App\Models\InsuranceProvider;
use App\Models\Invoice;
use App\Models\Patient;
use App\Models\PatientInsurance;
use App\Models\Payment;
use App\Models\PrescriptionItem;
use App\Models\Service;
use App\Models\Setting;
use App\Models\TreatmentPlan;
use App\Models\TreatmentPlanItem;
use App\Models\User;
use App\Models\Visit;
use App\Models\VisitService;
use App\Services\AppointmentService;
use App\Services\DashboardAnalyticsService;
use Carbon\CarbonImmutable;
use Database\Seeders\BillingSeeder;
use Database\Seeders\DentistScheduleSeeder;
use Database\Seeders\SettingSeeder;
use Database\Seeders\UserSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class VisitBillingAndHandoverTest extends TestCase
{
    use RefreshDatabase;

    private User $admin;
    private User $reception;
    private User $dentist;
    private User $accountant;
    private Patient $patient;
    private Service $consultService;
    private Service $fillingService;
    private Service $amoxMed;
    private Service $ibuprofenMed;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed([UserSeeder::class, SettingSeeder::class, BillingSeeder::class, DentistScheduleSeeder::class]);

        $this->admin = User::where('role', Role::Admin)->firstOrFail();
        $this->reception = User::where('role', Role::Receptionist)->where('is_active', true)->firstOrFail();
        $this->dentist = User::where('role', Role::Dentist)->where('is_active', true)->orderBy('id')->firstOrFail();
        $this->accountant = User::where('role', Role::Accountant)->firstOrFail();

        $this->consultService = Service::where('item_type', 'consultation')->firstOrFail();
        $this->fillingService = Service::where('item_type', 'service')->orderBy('id')->firstOrFail();
        $this->amoxMed = Service::where('code', 'MED-01')->firstOrFail();
        $this->ibuprofenMed = Service::where('code', 'MED-03')->firstOrFail();

        Setting::updateOrCreate(['key' => 'consultation_fee_required'], ['value' => '1']);
        Setting::updateOrCreate(['key' => 'consultation_service_id'], ['value' => (string) $this->consultService->id]);
        Setting::updateOrCreate(['key' => 'discount_approval_limit'], ['value' => '50000']);
        Setting::updateOrCreate(['key' => 'invoice_due_days'], ['value' => '14']);

        $this->patient = Patient::create([
            'patient_number' => 'TD-009100',
            'first_name' => 'Grace',
            'last_name' => 'Namukasa',
            'date_of_birth' => '1992-03-12',
            'gender' => 'female',
            'phone' => '+256772111222',
            'registered_by' => $this->reception->id,
        ]);
    }

    private function freeze(string $kampala): void
    {
        $this->travelTo(CarbonImmutable::parse($kampala));
    }

    /**
     * Helper: bring a patient through check-in, consultation payment, start, clinical work, and send-to-billing.
     */
    private function createReadyForBillingVisit(
        ?Patient $patient = null,
        bool $withService = true,
        bool $withClinicMed = true,
        bool $withExternalMed = false,
        ?TreatmentPlanItem $planItem = null
    ): Visit {
        $p = $patient ?? $this->patient;
        $appt = Appointment::create([
            'patient_id' => $p->id,
            'dentist_id' => $this->dentist->id,
            'starts_at' => AppointmentService::calendarInput('2027-01-12T09:00:00+03:00'),
            'ends_at' => AppointmentService::calendarInput('2027-01-12T09:30:00+03:00'),
            'status' => 'scheduled',
            'reason' => 'Toothache',
            'created_by' => $this->reception->id,
        ]);

        Sanctum::actingAs($this->reception);
        $visitId = $this->postJson("/api/v1/appointments/{$appt->id}/check-in")
            ->assertCreated()
            ->json('data.id');
        $visit = Visit::findOrFail($visitId);

        // Pay consultation fee in full
        $this->postJson("/api/v1/invoices/{$visit->consultation_invoice_id}/payments", [
            'amount' => (int) $this->consultService->default_price,
            'method' => 'cash',
        ])->assertCreated();

        // Dentist starts visit
        Sanctum::actingAs($this->dentist);
        $this->postJson("/api/v1/visits/{$visit->id}/start")->assertOk();
        $this->putJson("/api/v1/visits/{$visit->id}", [
            'chief_complaint' => 'CONFIDENTIAL_COMPLAINT_LOWER_MOLAR',
            'diagnosis' => 'CONFIDENTIAL_DIAGNOSIS_CARIES_36',
            'treatment_notes' => 'CONFIDENTIAL_TREATMENT_NOTES_LIDOCAINE',
        ])->assertOk();

        if ($planItem) {
            $this->postJson("/api/v1/visits/{$visit->id}/services/from-plan-item", [
                'treatment_plan_item_id' => $planItem->id,
            ])->assertCreated();
        } elseif ($withService) {
            $this->postJson("/api/v1/visits/{$visit->id}/services", [
                'service_id' => $this->fillingService->id,
                'tooth_number' => '36',
                'quantity' => 1,
            ])->assertCreated();
        }

        if ($withClinicMed) {
            $this->postJson("/api/v1/visits/{$visit->id}/prescription/items", [
                'service_id' => $this->amoxMed->id,
                'dose' => '1 capsule',
                'frequency' => '3 times a day',
                'duration_days' => 5,
                'quantity' => 15,
                'supplied_by_clinic' => true,
            ])->assertCreated();
        }

        if ($withExternalMed) {
            $this->postJson("/api/v1/visits/{$visit->id}/prescription/items", [
                'medicine_name' => 'Benzydamine Spray',
                'dose' => '2 sprays',
                'frequency' => 'Twice daily',
                'quantity' => 1,
                'supplied_by_clinic' => false,
            ])->assertCreated();
        }

        $sendPayload = (! $withService && ! $withClinicMed && ! $withExternalMed && ! $planItem)
            ? ['confirm_empty' => true]
            : [];

        $this->postJson("/api/v1/visits/{$visit->id}/send-to-billing", $sendPayload)->assertOk();

        return $visit->fresh(['visitServices', 'prescription.items', 'consultationInvoice']);
    }

    public function test_part1_abandoned_invoice_status_reversals_reports_and_backfill(): void
    {
        $this->freeze('2027-01-12T09:00:00+03:00');
        $appt = Appointment::create([
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentist->id,
            'starts_at' => AppointmentService::calendarInput('2027-01-12T09:00:00+03:00'),
            'ends_at' => AppointmentService::calendarInput('2027-01-12T09:30:00+03:00'),
            'status' => 'scheduled',
            'reason' => 'Checkup',
            'created_by' => $this->reception->id,
        ]);

        Sanctum::actingAs($this->reception);
        $visitId = $this->postJson("/api/v1/appointments/{$appt->id}/check-in")
            ->assertCreated()
            ->json('data.id');
        $visit = Visit::findOrFail($visitId);
        $invId = $visit->consultation_invoice_id;

        // Two partial payments totaling 30,000 of 50,000
        $p1 = $this->postJson("/api/v1/invoices/{$invId}/payments", [
            'amount' => 20000,
            'method' => 'cash',
        ])->assertCreated()->json('data.payment.id');
        $p2 = $this->postJson("/api/v1/invoices/{$invId}/payments", [
            'amount' => 10000,
            'method' => 'mobile_money',
        ])->assertCreated()->json('data.payment.id');

        // Patient leaves after partial payment -> invoice becomes 'abandoned', balance = 0, amount_paid = 30,000, total = 50,000
        $this->postJson("/api/v1/visits/{$visit->id}/leave", ['reason' => 'Could not wait'])->assertOk();

        $inv = Invoice::findOrFail($invId);
        $this->assertSame(Invoice::STATUS_ABANDONED, $inv->status);
        $this->assertSame(30000, (int) $inv->amount_paid);
        $this->assertSame(50000, (int) $inv->total);
        $this->assertSame(0, (int) $inv->balance);
        $this->assertTrue($visit->fresh()->needs_admin_review);

        // Cannot record payment on abandoned invoice
        $this->postJson("/api/v1/invoices/{$invId}/payments", [
            'amount' => 5000,
            'method' => 'cash',
        ])->assertStatus(422);

        // Filters & Reports check
        Sanctum::actingAs($this->admin);
        $this->getJson('/api/v1/invoices?status=paid')->assertOk()->assertJsonCount(0, 'data');
        $this->getJson('/api/v1/invoices?status=abandoned')->assertOk()->assertJsonCount(1, 'data');
        $this->getJson('/api/v1/invoices?invoice_type=consultation')->assertOk()->assertJsonCount(1, 'data');
        $this->getJson('/api/v1/invoices?invoice_type=treatment')->assertOk()->assertJsonCount(0, 'data');

        // Cash report counts real cash collected (30,000), while billed revenue by service & outstanding exclude abandoned
        $this->getJson('/api/v1/reports/daily-cash-summary?date=2027-01-12')
            ->assertOk()
            ->assertJsonPath('data.total_collected', 30000)
            ->assertJsonPath('data.cash_collected', 20000)
            ->assertJsonPath('data.mobile_money_collected', 10000);
        $this->getJson('/api/v1/reports/income-by-service?from=2027-01-12&to=2027-01-12')
            ->assertOk()
            ->assertJsonCount(0, 'data');
        $this->getJson('/api/v1/reports/outstanding-balances')
            ->assertOk()
            ->assertJsonCount(0, 'data');

        DashboardAnalyticsService::clearCache();
        $analytics = $this->getJson('/api/v1/dashboard/analytics?range=this_month')->assertOk()->json('data');
        $this->assertSame([], $analytics['revenue_by_service']['items']);
        $this->assertSame(30000, $analytics['revenue_expenses']['current_month_revenue']);

        // Reversing one partial payment leaves invoice 'abandoned' with amount_paid = 20,000
        $this->postJson("/api/v1/payments/{$p2}/reverse", ['reason' => 'Refunded mobile money'])->assertOk();
        $inv->refresh();
        $this->assertSame(Invoice::STATUS_ABANDONED, $inv->status);
        $this->assertSame(20000, (int) $inv->amount_paid);
        $this->assertSame(0, (int) $inv->balance);

        // Reversing the remaining payment -> amount_paid reaches 0 -> invoice voided & review resolved
        $this->postJson("/api/v1/payments/{$p1}/reverse", ['reason' => 'Refunded cash'])->assertOk();
        $inv->refresh();
        $this->assertSame(Invoice::STATUS_VOID, $inv->status);
        $this->assertSame(0, (int) $inv->amount_paid);
        $this->assertFalse($visit->fresh()->needs_admin_review);

        // Backfill query verification: simulate legacy consultation paid invoice with amount_paid < total on a left visit
        $legacyInv = Invoice::create([
            'invoice_number' => 'INV-009901',
            'patient_id' => $this->patient->id,
            'invoice_type' => Invoice::TYPE_CONSULTATION,
            'issued_at' => now(),
            'due_date' => '2027-01-12',
            'subtotal' => 50000,
            'total' => 50000,
            'amount_paid' => 15000,
            'balance' => 0,
            'status' => Invoice::STATUS_PAID,
            'created_by' => $this->reception->id,
        ]);
        Visit::create([
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentist->id,
            'status' => Visit::STATUS_LEFT_WITHOUT_BEING_SEEN,
            'source' => Visit::SOURCE_WALK_IN,
            'visited_at' => now(),
            'checked_in_at' => now(),
            'consultation_invoice_id' => $legacyInv->id,
            'needs_admin_review' => true,
        ]);
        // Unaffected normal paid general invoice
        $normalInv = Invoice::create([
            'invoice_number' => 'INV-009902',
            'patient_id' => $this->patient->id,
            'invoice_type' => Invoice::TYPE_GENERAL,
            'issued_at' => now(),
            'due_date' => '2027-01-12',
            'subtotal' => 100000,
            'total' => 100000,
            'amount_paid' => 100000,
            'balance' => 0,
            'status' => Invoice::STATUS_PAID,
            'created_by' => $this->reception->id,
        ]);

        // Re-run migration up() (idempotent) to verify backfill targets ONLY the partial consultation invoice
        $migration = require database_path('migrations/2026_12_23_000300_add_visit_billing_and_handover_schema.php');
        $migration->up();

        $this->assertSame(Invoice::STATUS_ABANDONED, $legacyInv->fresh()->status);
        $this->assertSame(Invoice::STATUS_PAID, $normalInv->fresh()->status);
    }

    public function test_preview_excludes_clinical_notes_issue_is_atomic_idempotent_and_validates_limits(): void
    {
        $this->freeze('2027-01-12T09:00:00+03:00');
        $plan = TreatmentPlan::create([
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentist->id,
            'title' => 'Tooth 36 Plan',
            'status' => 'in_progress',
        ]);
        $planItem = $plan->items()->create([
            'service_id' => $this->fillingService->id,
            'tooth_number' => '36',
            'description' => $this->fillingService->name,
            'quantity' => 1,
            'unit_price' => (int) $this->fillingService->default_price,
            'status' => 'planned',
        ]);

        $visit = $this->createReadyForBillingVisit(planItem: $planItem, withClinicMed: true, withExternalMed: true);
        $expectedSubtotal = (int) $this->fillingService->default_price + (15 * (int) $this->amoxMed->default_price);

        // Role check: Accountant & Dentist get 403 on visit billing endpoints
        Sanctum::actingAs($this->accountant);
        $this->getJson("/api/v1/visits/{$visit->id}/bill")->assertForbidden();
        $this->postJson("/api/v1/visits/{$visit->id}/billing/issue")->assertForbidden();
        $this->getJson("/api/v1/visits/{$visit->id}/medicines")->assertForbidden();

        Sanctum::actingAs($this->dentist);
        $this->getJson("/api/v1/visits/{$visit->id}/bill")->assertForbidden();
        $this->get("/api/v1/visits/{$visit->id}/statement-pdf")->assertForbidden();

        // Manual invoice path blocked for plan item belonging to an in-flight visit
        Sanctum::actingAs($this->accountant);
        $this->postJson('/api/v1/invoices', [
            'patient_id' => $this->patient->id,
            'items' => [[
                'treatment_plan_item_id' => $planItem->id,
                'description' => $planItem->description,
                'quantity' => 1,
                'unit_price' => $planItem->unit_price,
            ]],
        ])->assertStatus(409)->assertJsonPath('message', 'Bill this through the visit.');

        // Preview as Receptionist — must NOT leak clinical data
        Sanctum::actingAs($this->reception);
        $previewRes = $this->getJson("/api/v1/visits/{$visit->id}/bill")->assertOk();
        $previewJson = json_encode($previewRes->json());
        $this->assertStringNotContainsString('CONFIDENTIAL_DIAGNOSIS_CARIES_36', $previewJson);
        $this->assertStringNotContainsString('CONFIDENTIAL_TREATMENT_NOTES_LIDOCAINE', $previewJson);
        $this->assertStringNotContainsString('CONFIDENTIAL_COMPLAINT_LOWER_MOLAR', $previewJson);
        $previewRes->assertJsonPath('data.mode', 'preview')
            ->assertJsonPath('data.combined.treatment_subtotal', $expectedSubtotal)
            ->assertJsonPath('data.external_medicines_count', 1)
            ->assertJsonCount(2, 'data.preview_lines');

        // Receptionist discount over limit (50,000) -> 422
        $this->postJson("/api/v1/visits/{$visit->id}/billing/issue", [
            'discount_amount' => 60000,
            'discount_reason' => 'Too high for reception',
        ])->assertStatus(422);

        // Discount exceeding subtotal -> 422 (even as Admin)
        Sanctum::actingAs($this->admin);
        $this->postJson("/api/v1/visits/{$visit->id}/billing/issue", [
            'discount_amount' => $expectedSubtotal + 1000,
            'discount_reason' => 'Too high',
        ])->assertStatus(422);

        // Discount exceeding remaining patient share after Admin manual insurance -> 422
        $this->postJson("/api/v1/visits/{$visit->id}/billing/issue", [
            'discount_amount' => 20000,
            'discount_reason' => 'Courtesy',
            'insurance_mode' => 'manual',
            'manual_reason' => 'Admin manual test',
            'insurance_amount' => $expectedSubtotal - 10000,
            'insurance_provider_name' => 'AAR',
        ])->assertStatus(422);

        // Valid issue as Receptionist (discount 20,000 within limit)
        Sanctum::actingAs($this->reception);
        $issueRes = $this->postJson("/api/v1/visits/{$visit->id}/billing/issue", [
            'discount_amount' => 20000,
            'discount_reason' => 'Returning patient',
        ])->assertCreated();

        $treatInvId = $issueRes->json('data.invoice.id');
        $this->assertSame(Visit::STATUS_AWAITING_PAYMENT, $issueRes->json('data.visit.status'));
        $this->assertSame($expectedSubtotal - 20000, (int) $issueRes->json('data.invoice.total'));
        $this->assertSame(Invoice::TYPE_TREATMENT, $issueRes->json('data.invoice.invoice_type'));

        // All lines marked billed atomically
        $this->assertSame($treatInvId, VisitService::where('visit_id', $visit->id)->firstOrFail()->billed_invoice_id);
        $this->assertSame($treatInvId, $planItem->fresh()->billed_invoice_id);
        $clinicMed = PrescriptionItem::where('supplied_by_clinic', true)->firstOrFail();
        $extMed = PrescriptionItem::where('supplied_by_clinic', false)->firstOrFail();
        $this->assertSame($treatInvId, $clinicMed->billed_invoice_id);
        $this->assertNull($extMed->billed_invoice_id);

        // Second issue call -> 409 (double billing impossible)
        $this->postJson("/api/v1/visits/{$visit->id}/billing/issue")->assertStatus(409);

        // Statement PDF works for Receptionist, Admin, AND Accountant with ZERO clinical text
        foreach ([$this->reception, $this->admin, $this->accountant] as $user) {
            Sanctum::actingAs($user);
            $this->get("/api/v1/visits/{$visit->id}/statement-pdf?format=a4")
                ->assertOk()
                ->assertHeader('content-type', 'application/pdf');
            $this->get("/api/v1/visits/{$visit->id}/statement-pdf?format=narrow")
                ->assertOk()
                ->assertHeader('content-type', 'application/pdf');
        }

        // Verify Blade statement HTML has billing details and ZERO clinical fields
        $statementData = app(\App\Services\VisitBillingService::class)->buildStatementData($visit->fresh());
        $html = view('pdf.visit-statement', [
            'statement' => $statementData,
            'clinic' => ['clinic_name' => 'Trust Dental', 'address' => 'Mbarara'],
            'narrow' => false,
        ])->render();
        $this->assertStringContainsString('VISIT STATEMENT', $html);
        $this->assertStringContainsString($visit->consultationInvoice->invoice_number, $html);
        $this->assertStringContainsString($issueRes->json('data.invoice.invoice_number'), $html);
        $this->assertStringNotContainsString('CONFIDENTIAL_DIAGNOSIS_CARIES_36', $html);
        $this->assertStringNotContainsString('CONFIDENTIAL_TREATMENT_NOTES_LIDOCAINE', $html);
    }

    public function test_return_to_doctor_void_reissue_and_zero_line_billing(): void
    {
        $this->freeze('2027-01-12T09:00:00+03:00');
        $visit = $this->createReadyForBillingVisit(withService: true, withClinicMed: false);

        // Return to doctor requires reason
        Sanctum::actingAs($this->reception);
        $this->postJson("/api/v1/visits/{$visit->id}/return-to-doctor", ['reason' => ''])->assertStatus(422);

        $this->postJson("/api/v1/visits/{$visit->id}/return-to-doctor", [
            'reason' => 'Forgot to add periapical X-ray',
        ])->assertOk()->assertJsonPath('data.status', Visit::STATUS_WITH_DOCTOR);

        $this->assertSame(1, $visit->fresh()->returned_to_doctor_count);

        // Dentist can edit clinical notes & add another service again
        Sanctum::actingAs($this->dentist);
        $this->putJson("/api/v1/visits/{$visit->id}", [
            'diagnosis' => 'Updated diagnosis after return',
        ])->assertOk();
        $this->postJson("/api/v1/visits/{$visit->id}/send-to-billing")->assertOk();

        // Issue treatment invoice, then return-to-doctor is blocked (409)
        Sanctum::actingAs($this->reception);
        $treatInvId = $this->postJson("/api/v1/visits/{$visit->id}/billing/issue")
            ->assertCreated()
            ->json('data.invoice.id');
        $this->postJson("/api/v1/visits/{$visit->id}/return-to-doctor", [
            'reason' => 'Need to change',
        ])->assertStatus(409);

        // Void unpaid treatment invoice -> releases lines and moves visit back to ready_for_billing
        Sanctum::actingAs($this->admin);
        $this->postJson("/api/v1/invoices/{$treatInvId}/void", [
            'reason' => 'Re-issuing with discount',
        ])->assertOk();

        $this->assertSame(Visit::STATUS_READY_FOR_BILLING, $visit->fresh()->status);
        $this->assertNull(VisitService::where('visit_id', $visit->id)->firstOrFail()->billed_invoice_id);

        // Can now reissue cleanly
        Sanctum::actingAs($this->reception);
        $this->postJson("/api/v1/visits/{$visit->id}/billing/issue", [
            'discount_amount' => 10000,
            'discount_reason' => 'Corrected bill',
        ])->assertCreated();

        // Zero billable lines visit -> skips invoice and completes directly
        $otherPatient = Patient::create([
            'patient_number' => 'TD-009101',
            'first_name' => 'Peter',
            'last_name' => 'Kato',
            'date_of_birth' => '1988-05-05',
            'gender' => 'male',
            'phone' => '+256772555111',
            'registered_by' => $this->reception->id,
        ]);
        $emptyVisit = $this->createReadyForBillingVisit(
            patient: $otherPatient,
            withService: false,
            withClinicMed: false
        );
        Sanctum::actingAs($this->reception);
        $noCharge = $this->postJson("/api/v1/visits/{$emptyVisit->id}/billing/issue", [
            'no_charge_note' => 'Consultation review only',
        ])->assertCreated();

        $this->assertNull($noCharge->json('data.invoice'));
        $this->assertSame(Visit::STATUS_COMPLETED, $noCharge->json('data.visit.status'));
        $this->assertNotNull($emptyVisit->fresh()->completed_at);
    }

    public function test_payment_advancement_reversals_handover_early_release_not_collected_and_close_with_balance(): void
    {
        $this->freeze('2027-01-12T09:00:00+03:00');
        $visit = $this->createReadyForBillingVisit(withService: true, withClinicMed: true);

        // Add a second clinic medicine before send? Already sent, so let's add via return-to-doctor or test single + two items
        Sanctum::actingAs($this->reception);
        $this->postJson("/api/v1/visits/{$visit->id}/return-to-doctor", ['reason' => 'Add painkiller'])->assertOk();
        Sanctum::actingAs($this->dentist);
        $this->postJson("/api/v1/visits/{$visit->id}/prescription/items", [
            'service_id' => $this->ibuprofenMed->id,
            'dose' => '1 tablet',
            'frequency' => '3 times a day',
            'quantity' => 10,
            'supplied_by_clinic' => true,
        ])->assertCreated();
        $this->postJson("/api/v1/visits/{$visit->id}/send-to-billing")->assertOk();

        Sanctum::actingAs($this->reception);
        $issueRes = $this->postJson("/api/v1/visits/{$visit->id}/billing/issue")->assertCreated();
        $treatInvId = $issueRes->json('data.invoice.id');
        $total = (int) $issueRes->json('data.invoice.total');
        $this->assertSame(Visit::STATUS_AWAITING_PAYMENT, $visit->fresh()->status);

        // Handover before payment is blocked (409 "The bill has not been paid.")
        $this->postJson("/api/v1/visits/{$visit->id}/medicines/hand-over", ['all' => true])
            ->assertStatus(409)
            ->assertJsonPath('message', 'The bill has not been paid.');

        // Partial payment does NOT advance visit
        $pay1 = $this->postJson("/api/v1/invoices/{$treatInvId}/payments", [
            'amount' => 50000,
            'method' => 'cash',
        ])->assertCreated()->json('data.payment.id');
        $this->assertSame(Visit::STATUS_AWAITING_PAYMENT, $visit->fresh()->status);

        // Full payment advances to awaiting_medicine (because 2 clinic medicines are pending)
        $pay2 = $this->postJson("/api/v1/invoices/{$treatInvId}/payments", [
            'amount' => $total - 50000,
            'method' => 'mobile_money',
        ])->assertCreated()->json('data.payment.id');
        $this->assertSame(Visit::STATUS_AWAITING_MEDICINE, $visit->fresh()->status);

        // Payment reversal while awaiting_medicine and NOTHING handed over -> moves back to awaiting_payment
        Sanctum::actingAs($this->admin);
        $this->postJson("/api/v1/payments/{$pay2}/reverse", ['reason' => 'Wrong mobile money ref'])->assertOk();
        $this->assertSame(Visit::STATUS_AWAITING_PAYMENT, $visit->fresh()->status);

        // Re-pay full balance -> back to awaiting_medicine
        Sanctum::actingAs($this->reception);
        $pay3 = $this->postJson("/api/v1/invoices/{$treatInvId}/payments", [
            'amount' => $total - 50000,
            'method' => 'card',
        ])->assertCreated()->json('data.payment.id');
        $this->assertSame(Visit::STATUS_AWAITING_MEDICINE, $visit->fresh()->status);

        $meds = $this->getJson("/api/v1/visits/{$visit->id}/medicines")->assertOk()->json('data.items');
        $this->assertCount(2, $meds);

        // Hand over first item (and repeat to verify idempotency)
        $this->postJson("/api/v1/visits/{$visit->id}/medicines/hand-over", ['item_ids' => [$meds[0]['id']]])
            ->assertOk()
            ->assertJsonPath('data.visit.status', Visit::STATUS_AWAITING_MEDICINE);
        $this->postJson("/api/v1/visits/{$visit->id}/medicines/hand-over", ['item_ids' => [$meds[0]['id']]])
            ->assertOk();

        // Payment reversal after ANY medicine handed over -> 409
        Sanctum::actingAs($this->admin);
        $this->postJson("/api/v1/payments/{$pay3}/reverse", ['reason' => 'Try after handover'])
            ->assertStatus(409);

        // Mark second item not_collected (reason required) -> auto-completes visit, no auto-refund
        Sanctum::actingAs($this->reception);
        $this->postJson("/api/v1/prescription-items/{$meds[1]['id']}/not-collected", ['reason' => ''])
            ->assertStatus(422);
        $this->postJson("/api/v1/prescription-items/{$meds[1]['id']}/not-collected", [
            'reason' => 'Patient already has Ibuprofen at home',
        ])->assertOk()->assertJsonPath('data.visit.status', Visit::STATUS_COMPLETED);

        $this->assertNotNull($visit->fresh()->completed_at);
        $this->assertSame($total, (int) Invoice::findOrFail($treatInvId)->amount_paid);

        // Payment reversal on completed visit -> 409
        Sanctum::actingAs($this->admin);
        $this->postJson("/api/v1/payments/{$pay1}/reverse", ['reason' => 'After complete'])
            ->assertStatus(409);

        // Second visit: Admin early release + Admin close with balance
        $p2 = Patient::create([
            'patient_number' => 'TD-009102',
            'first_name' => 'Sarah',
            'last_name' => 'Achieng',
            'date_of_birth' => '1994-07-07',
            'gender' => 'female',
            'phone' => '+256772555222',
            'registered_by' => $this->reception->id,
        ]);
        $visit2 = $this->createReadyForBillingVisit(patient: $p2, withService: true, withClinicMed: true);
        Sanctum::actingAs($this->reception);
        $inv2Id = $this->postJson("/api/v1/visits/{$visit2->id}/billing/issue")
            ->assertCreated()
            ->json('data.invoice.id');

        // Receptionist cannot release early or close with balance (403)
        $this->postJson("/api/v1/visits/{$visit2->id}/medicines/release-early", ['reason' => 'No perm'])->assertForbidden();
        $this->postJson("/api/v1/visits/{$visit2->id}/close-with-balance", ['reason' => 'No perm'])->assertForbidden();

        // Admin approves early release -> Receptionist can hand over while still awaiting_payment
        Sanctum::actingAs($this->admin);
        $this->postJson("/api/v1/visits/{$visit2->id}/medicines/release-early", [
            'reason' => 'Director approved corporate credit',
        ])->assertOk();

        Sanctum::actingAs($this->reception);
        $this->postJson("/api/v1/visits/{$visit2->id}/medicines/hand-over", ['all' => true])
            ->assertOk()
            ->assertJsonPath('data.visit.status', Visit::STATUS_AWAITING_PAYMENT); // Does NOT complete while balance > 0

        // Admin closes with balance -> visit completed, invoice stays in outstanding balances, visible in needs-attention
        Sanctum::actingAs($this->admin);
        $this->postJson("/api/v1/visits/{$visit2->id}/close-with-balance", [
            'reason' => 'Will clear next Monday',
        ])->assertOk()->assertJsonPath('data.status', Visit::STATUS_COMPLETED);

        $this->assertTrue($visit2->fresh()->closed_with_balance);
        $this->assertGreaterThan(0, (int) Invoice::findOrFail($inv2Id)->balance);
        $this->getJson('/api/v1/reports/outstanding-balances')
            ->assertOk()
            ->assertJsonFragment(['invoice_id' => $inv2Id]);
        $this->getJson('/api/v1/visits/needs-attention')
            ->assertOk()
            ->assertJsonFragment(['visit_id' => $visit2->id]);

        // Revenue by service grouping: Consultation, Medicines, and individual clinical service
        DashboardAnalyticsService::clearCache();
        $repServices = collect($this->getJson('/api/v1/reports/income-by-service?from=2027-01-12&to=2027-01-12')->assertOk()->json('data'))
            ->pluck('service')
            ->all();
        $this->assertContains('Consultation', $repServices);
        $this->assertContains('Medicines', $repServices);
        $this->assertContains($this->fillingService->name, $repServices);

        $analyticsServices = collect($this->getJson('/api/v1/dashboard/analytics?range=this_month')->assertOk()->json('data.revenue_by_service.items'))
            ->pluck('service')
            ->all();
        $this->assertContains('Consultation', $analyticsServices);
        $this->assertContains('Medicines', $analyticsServices);
        $this->assertContains($this->fillingService->name, $analyticsServices);
    }
}
