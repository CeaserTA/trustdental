<?php

namespace Tests\Feature;

use App\Enums\Role;
use App\Models\Appointment;
use App\Models\AuditLog;
use App\Models\InsuranceProvider;
use App\Models\Invoice;
use App\Models\Patient;
use App\Models\PatientInsurance;
use App\Models\Service;
use App\Models\Setting;
use App\Models\User;
use App\Models\Visit;
use App\Services\AppointmentService;
use Carbon\CarbonImmutable;
use Database\Seeders\BillingSeeder;
use Database\Seeders\DentistScheduleSeeder;
use Database\Seeders\SettingSeeder;
use Database\Seeders\UserSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class JourneyEndToEndTest extends TestCase
{
    use RefreshDatabase;

    private User $admin;
    private User $reception;
    private User $dentist;
    private User $accountant;
    private Service $consultService;
    private Service $fillingService;
    private Service $amoxMed;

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

        Setting::updateOrCreate(['key' => 'consultation_fee_required'], ['value' => '1']);
        Setting::updateOrCreate(['key' => 'consultation_service_id'], ['value' => (string) $this->consultService->id]);
        Setting::updateOrCreate(['key' => 'discount_approval_limit'], ['value' => '50000']);
    }

    private function freeze(string $kampala): void
    {
        $this->travelTo(CarbonImmutable::parse($kampala));
    }

    public function test_full_patient_journey_booked_and_walk_in_happy_paths_reconcile_reports(): void
    {
        $this->freeze('2027-01-12T09:00:00+03:00');
        $consPrice = (int) $this->consultService->default_price; // 50,000
        $servicePrice = (int) $this->fillingService->default_price;
        $medTotal = 15 * (int) $this->amoxMed->default_price; // 22,500
        $discount = 10000;

        // 1. Register Patient A (Booked variant)
        Sanctum::actingAs($this->reception);
        $patientAId = $this->postJson('/api/v1/patients', [
            'first_name' => 'Grace',
            'last_name' => 'Namukasa',
            'date_of_birth' => '1992-03-12',
            'gender' => 'female',
            'phone' => '0772123456',
            'registration_source' => 'walk_in',
        ])->assertCreated()->json('data.id');

        $apptA = Appointment::create([
            'patient_id' => $patientAId,
            'dentist_id' => $this->dentist->id,
            'starts_at' => AppointmentService::calendarInput('2027-01-12T09:00:00+03:00'),
            'ends_at' => AppointmentService::calendarInput('2027-01-12T09:30:00+03:00'),
            'status' => 'confirmed',
            'reason' => 'Molar pain',
            'created_by' => $this->reception->id,
        ]);

        // Check in -> awaiting_consultation_fee
        $visitAData = $this->postJson("/api/v1/appointments/{$apptA->id}/check-in")->assertCreated()->json('data');
        $visitAId = $visitAData['id'];
        $consInvAId = $visitAData['consultation_invoice_id'];
        $this->assertSame(Visit::STATUS_AWAITING_CONSULTATION_FEE, $visitAData['status']);

        // Pay consultation fee -> waiting_for_doctor
        $this->postJson("/api/v1/invoices/{$consInvAId}/payments", [
            'amount' => $consPrice,
            'method' => 'cash',
        ])->assertCreated();
        $this->assertSame(Visit::STATUS_WAITING_FOR_DOCTOR, Visit::findOrFail($visitAId)->status);

        // Dentist starts -> adds service, clinic medicine, external medicine -> sends to billing
        Sanctum::actingAs($this->dentist);
        $this->postJson("/api/v1/visits/{$visitAId}/start")->assertOk();
        $this->putJson("/api/v1/visits/{$visitAId}", ['diagnosis' => 'Caries tooth 36'])->assertOk();
        $this->postJson("/api/v1/visits/{$visitAId}/services", [
            'service_id' => $this->fillingService->id,
            'tooth_number' => '36',
            'quantity' => 1,
        ])->assertCreated();
        $this->postJson("/api/v1/visits/{$visitAId}/prescription/items", [
            'service_id' => $this->amoxMed->id,
            'dose' => '1 capsule',
            'frequency' => '3 times a day',
            'duration_days' => 5,
            'quantity' => 15,
            'supplied_by_clinic' => true,
        ])->assertCreated();
        $this->postJson("/api/v1/visits/{$visitAId}/prescription/items", [
            'medicine_name' => 'Warm saline rinse',
            'dose' => '1 glass',
            'frequency' => 'Twice daily',
            'quantity' => 1,
            'supplied_by_clinic' => false,
        ])->assertCreated();
        $this->postJson("/api/v1/visits/{$visitAId}/send-to-billing")->assertOk();

        // Receptionist previews & issues bill with 10,000 discount
        Sanctum::actingAs($this->reception);
        $this->getJson("/api/v1/visits/{$visitAId}/bill")
            ->assertOk()
            ->assertJsonPath('data.mode', 'preview')
            ->assertJsonPath('data.combined.treatment_subtotal', $servicePrice + $medTotal);

        $treatA = $this->postJson("/api/v1/visits/{$visitAId}/billing/issue", [
            'discount_amount' => $discount,
            'discount_reason' => 'Loyalty discount',
        ])->assertCreated()->json('data.invoice');
        $treatATotal = $servicePrice + $medTotal - $discount;
        $this->assertSame($treatATotal, (int) $treatA['total']);
        $this->assertSame(Visit::STATUS_AWAITING_PAYMENT, Visit::findOrFail($visitAId)->status);

        // Partial payment then full payment -> awaiting_medicine
        $this->postJson("/api/v1/invoices/{$treatA['id']}/payments", [
            'amount' => 50000,
            'method' => 'cash',
        ])->assertCreated();
        $this->assertSame(Visit::STATUS_AWAITING_PAYMENT, Visit::findOrFail($visitAId)->status);

        $this->postJson("/api/v1/invoices/{$treatA['id']}/payments", [
            'amount' => $treatATotal - 50000,
            'method' => 'mobile_money',
        ])->assertCreated();
        $this->assertSame(Visit::STATUS_AWAITING_MEDICINE, Visit::findOrFail($visitAId)->status);

        // Hand over clinic medicine -> completed
        $this->postJson("/api/v1/visits/{$visitAId}/medicines/hand-over", ['all' => true])
            ->assertOk()
            ->assertJsonPath('data.visit.status', Visit::STATUS_COMPLETED);

        // 2. Walk-in variant (Patient B, service only, no medicines -> completes right upon full payment)
        $patientBId = $this->postJson('/api/v1/patients', [
            'first_name' => 'Moses',
            'last_name' => 'Okello',
            'date_of_birth' => '1989-08-20',
            'gender' => 'male',
            'phone' => '0772654321',
            'registration_source' => 'walk_in',
        ])->assertCreated()->json('data.id');

        $walkIn = $this->postJson('/api/v1/visits/walk-in', [
            'patient_id' => $patientBId,
            'dentist_id' => $this->dentist->id,
            'reason' => 'Emergency filling',
        ])->assertCreated()->json('data');
        $visitBId = $walkIn['id'];

        $this->postJson("/api/v1/invoices/{$walkIn['consultation_invoice_id']}/payments", [
            'amount' => $consPrice,
            'method' => 'card',
        ])->assertCreated();

        Sanctum::actingAs($this->dentist);
        $this->postJson("/api/v1/visits/{$visitBId}/start")->assertOk();
        $this->putJson("/api/v1/visits/{$visitBId}", ['diagnosis' => 'Chipped incisor'])->assertOk();
        $this->postJson("/api/v1/visits/{$visitBId}/services", [
            'service_id' => $this->fillingService->id,
            'tooth_number' => '11',
            'quantity' => 1,
        ])->assertCreated();
        $this->postJson("/api/v1/visits/{$visitBId}/send-to-billing")->assertOk();

        Sanctum::actingAs($this->reception);
        $treatB = $this->postJson("/api/v1/visits/{$visitBId}/billing/issue")->assertCreated()->json('data.invoice');
        $this->postJson("/api/v1/invoices/{$treatB['id']}/payments", [
            'amount' => $servicePrice,
            'method' => 'cash',
        ])->assertCreated();
        $this->assertSame(Visit::STATUS_COMPLETED, Visit::findOrFail($visitBId)->status);

        // Verify reports & audit trail reconcile completely
        Sanctum::actingAs($this->accountant);
        $expectedCashTotal = $consPrice + $treatATotal + $consPrice + $servicePrice;
        $this->getJson('/api/v1/reports/daily-cash-summary?date=2027-01-12')
            ->assertOk()
            ->assertJsonPath('data.total_collected', $expectedCashTotal);
        $this->getJson('/api/v1/reports/outstanding-balances')
            ->assertOk()
            ->assertJsonCount(0, 'data');

        $byService = collect($this->getJson('/api/v1/reports/income-by-service?from=2027-01-12&to=2027-01-12')->assertOk()->json('data'))
            ->keyBy('service');
        $this->assertSame($consPrice * 2, (int) $byService['Consultation']['total']);
        $this->assertTrue($byService->has('Medicines'));
        $this->assertTrue($byService->has($this->fillingService->name));

        $this->assertGreaterThan(0, AuditLog::where('action', 'visit_bill_issued')->count());
        $this->assertGreaterThan(0, AuditLog::where('action', 'medicines_handed_over')->count());
    }

    public function test_journey_variants_insured_waiver_left_partial_return_void_and_close_with_balance(): void
    {
        $this->freeze('2027-01-12T09:00:00+03:00');
        $consPrice = (int) $this->consultService->default_price;
        $servicePrice = (int) $this->fillingService->default_price;
        $medTotal = 10 * (int) $this->amoxMed->default_price;

        $provider = InsuranceProvider::updateOrCreate(
            ['name' => 'UAP Old Mutual Uganda'],
            [
                'contact' => '+256772000999',
                'is_active' => true,
                'covers_consultation' => true,
            ]
        );

        // Variant 1: Insured patient (consultation cleared by insurance, treatment partly covered by insurance)
        $pIns = Patient::create([
            'patient_number' => 'TD-009201',
            'first_name' => 'Insured',
            'last_name' => 'Patient',
            'date_of_birth' => '1991-01-01',
            'gender' => 'female',
            'phone' => '+256772900001',
            'registered_by' => $this->reception->id,
        ]);
        $pi = PatientInsurance::create([
            'patient_id' => $pIns->id,
            'insurance_provider_id' => $provider->id,
            'member_number' => 'UAP-100',
            'verification_status' => PatientInsurance::VERIFICATION_VERIFIED,
            'verified_by' => $this->reception->id,
            'verified_at' => now(),
            'verification_note' => 'Verified active UAP policy',
            'is_active' => true,
        ]);

        Sanctum::actingAs($this->reception);
        $vIns = $this->postJson('/api/v1/visits/walk-in', [
            'patient_id' => $pIns->id,
            'dentist_id' => $this->dentist->id,
            'reason' => 'Insured check',
        ])->assertCreated()->json('data');

        $this->postJson("/api/v1/visits/{$vIns['id']}/consultation/insurance-clear", [
            'patient_insurance_id' => $pi->id,
            'card_seen' => true,
        ])->assertOk()->assertJsonPath('data.status', Visit::STATUS_WAITING_FOR_DOCTOR);

        Sanctum::actingAs($this->dentist);
        $this->postJson("/api/v1/visits/{$vIns['id']}/start")->assertOk();
        $this->putJson("/api/v1/visits/{$vIns['id']}", ['diagnosis' => 'Caries'])->assertOk();
        $this->postJson("/api/v1/visits/{$vIns['id']}/services", [
            'service_id' => $this->fillingService->id,
            'quantity' => 1,
        ])->assertCreated();
        $this->postJson("/api/v1/visits/{$vIns['id']}/prescription/items", [
            'service_id' => $this->amoxMed->id,
            'dose' => '1 cap',
            'frequency' => 'TID',
            'quantity' => 10,
            'supplied_by_clinic' => true,
        ])->assertCreated();
        $this->postJson("/api/v1/visits/{$vIns['id']}/send-to-billing")->assertOk();

        // Admin issues treatment bill with manual partial insurance (or computed 0% co-pay)
        Sanctum::actingAs($this->admin);
        $insPortion = 100000;
        $tIns = $this->postJson("/api/v1/visits/{$vIns['id']}/billing/issue", [
            'insurance_mode' => 'manual',
            'manual_reason' => 'Insurer approved partial cover for this procedure',
            'insurance_amount' => $insPortion,
            'insurance_provider_name' => $provider->name,
        ])->assertCreated()->json('data.invoice');
        Sanctum::actingAs($this->reception);
        $patientRemainder = ($servicePrice + $medTotal) - $insPortion;
        $this->postJson("/api/v1/invoices/{$tIns['id']}/payments", [
            'amount' => $patientRemainder,
            'method' => 'cash',
        ])->assertCreated();
        $this->postJson("/api/v1/visits/{$vIns['id']}/medicines/hand-over", ['all' => true])
            ->assertOk()
            ->assertJsonPath('data.visit.status', Visit::STATUS_COMPLETED);

        // Variant 2: Emergency waiver requested by Receptionist, approved by Admin
        $pWaive = Patient::create([
            'patient_number' => 'TD-009202',
            'first_name' => 'Waiver',
            'last_name' => 'Patient',
            'date_of_birth' => '1990-02-02',
            'gender' => 'male',
            'phone' => '+256772900002',
            'registered_by' => $this->reception->id,
        ]);
        $vWaive = $this->postJson('/api/v1/visits/walk-in', [
            'patient_id' => $pWaive->id,
            'dentist_id' => $this->dentist->id,
            'reason' => 'Severe bleeding',
        ])->assertCreated()->json('data');
        $waiverReqId = $this->postJson("/api/v1/visits/{$vWaive['id']}/consultation/waiver-request", [
            'reason' => 'Emergency bleeding',
        ])->assertCreated()->json('data.id');

        Sanctum::actingAs($this->admin);
        $this->postJson("/api/v1/waiver-requests/{$waiverReqId}/approve", ['note' => 'Approved emergency'])
            ->assertOk();
        $this->assertSame(Visit::STATUS_WAITING_FOR_DOCTOR, Visit::findOrFail($vWaive['id'])->status);
        $this->assertSame(Invoice::STATUS_VOID, Invoice::findOrFail($vWaive['consultation_invoice_id'])->status);

        // Variant 3: Patient left after FULL payment + Patient left after PARTIAL payment (abandoned)
        $pLeftFull = Patient::create([
            'patient_number' => 'TD-009203',
            'first_name' => 'LeftFull',
            'last_name' => 'Patient',
            'date_of_birth' => '1987-03-03',
            'gender' => 'male',
            'phone' => '+256772900003',
            'registered_by' => $this->reception->id,
        ]);
        Sanctum::actingAs($this->reception);
        $vLeftFull = $this->postJson('/api/v1/visits/walk-in', [
            'patient_id' => $pLeftFull->id,
            'dentist_id' => $this->dentist->id,
        ])->assertCreated()->json('data');
        $this->postJson("/api/v1/invoices/{$vLeftFull['consultation_invoice_id']}/payments", [
            'amount' => $consPrice,
            'method' => 'cash',
        ])->assertCreated();
        $this->postJson("/api/v1/visits/{$vLeftFull['id']}/leave", ['reason' => 'Emergency call'])->assertOk();
        $this->assertSame(Invoice::STATUS_PAID, Invoice::findOrFail($vLeftFull['consultation_invoice_id'])->status);

        $pLeftPartial = Patient::create([
            'patient_number' => 'TD-009204',
            'first_name' => 'LeftPartial',
            'last_name' => 'Patient',
            'date_of_birth' => '1986-04-04',
            'gender' => 'female',
            'phone' => '+256772900004',
            'registered_by' => $this->reception->id,
        ]);
        $vLeftPartial = $this->postJson('/api/v1/visits/walk-in', [
            'patient_id' => $pLeftPartial->id,
            'dentist_id' => $this->dentist->id,
        ])->assertCreated()->json('data');
        $this->postJson("/api/v1/invoices/{$vLeftPartial['consultation_invoice_id']}/payments", [
            'amount' => 20000,
            'method' => 'cash',
        ])->assertCreated();
        $this->postJson("/api/v1/visits/{$vLeftPartial['id']}/leave", ['reason' => 'Left before balance'])->assertOk();
        $abandonedInv = Invoice::findOrFail($vLeftPartial['consultation_invoice_id']);
        $this->assertSame(Invoice::STATUS_ABANDONED, $abandonedInv->status);
        $this->assertSame(0, (int) $abandonedInv->balance);

        // Variant 4: Return to doctor -> void & reissue -> Admin close with balance
        $pCwb = Patient::create([
            'patient_number' => 'TD-009205',
            'first_name' => 'Credit',
            'last_name' => 'Patient',
            'date_of_birth' => '1985-05-05',
            'gender' => 'male',
            'phone' => '+256772900005',
            'registered_by' => $this->reception->id,
        ]);
        $vCwb = $this->postJson('/api/v1/visits/walk-in', [
            'patient_id' => $pCwb->id,
            'dentist_id' => $this->dentist->id,
        ])->assertCreated()->json('data');
        $this->postJson("/api/v1/invoices/{$vCwb['consultation_invoice_id']}/payments", [
            'amount' => $consPrice,
            'method' => 'cash',
        ])->assertCreated();

        Sanctum::actingAs($this->dentist);
        $this->postJson("/api/v1/visits/{$vCwb['id']}/start")->assertOk();
        $this->putJson("/api/v1/visits/{$vCwb['id']}", ['diagnosis' => 'Initial'])->assertOk();
        $this->postJson("/api/v1/visits/{$vCwb['id']}/services", [
            'service_id' => $this->fillingService->id,
            'quantity' => 1,
        ])->assertCreated();
        $this->postJson("/api/v1/visits/{$vCwb['id']}/send-to-billing")->assertOk();

        // Return to doctor
        Sanctum::actingAs($this->reception);
        $this->postJson("/api/v1/visits/{$vCwb['id']}/return-to-doctor", ['reason' => 'Confirm tooth'])->assertOk();
        Sanctum::actingAs($this->dentist);
        $this->putJson("/api/v1/visits/{$vCwb['id']}", ['diagnosis' => 'Confirmed tooth 46'])->assertOk();
        $this->postJson("/api/v1/visits/{$vCwb['id']}/send-to-billing")->assertOk();

        // Issue -> Void -> Reissue
        Sanctum::actingAs($this->reception);
        $firstInvId = $this->postJson("/api/v1/visits/{$vCwb['id']}/billing/issue")->assertCreated()->json('data.invoice.id');
        Sanctum::actingAs($this->admin);
        $this->postJson("/api/v1/invoices/{$firstInvId}/void", ['reason' => 'Recalculate'])->assertOk();
        Sanctum::actingAs($this->reception);
        $reissued = $this->postJson("/api/v1/visits/{$vCwb['id']}/billing/issue", [
            'discount_amount' => 15000,
            'discount_reason' => 'Courtesy',
        ])->assertCreated()->json('data.invoice');
        $expectedOutstanding = $servicePrice - 15000;

        // Admin closes with balance -> stays in outstanding balances
        Sanctum::actingAs($this->admin);
        $this->postJson("/api/v1/visits/{$vCwb['id']}/close-with-balance", [
            'reason' => 'Approved payment plan',
        ])->assertOk()->assertJsonPath('data.status', Visit::STATUS_COMPLETED);

        // Final reconciliation across ALL 4 variants
        $expectedCashCollected = $patientRemainder + $consPrice + 20000 + $consPrice;
        $this->getJson('/api/v1/reports/daily-cash-summary?date=2027-01-12')
            ->assertOk()
            ->assertJsonPath('data.total_collected', $expectedCashCollected);

        $outstanding = $this->getJson('/api/v1/reports/outstanding-balances')->assertOk()->json('data');
        $this->assertCount(1, $outstanding);
        $this->assertSame($reissued['id'], $outstanding[0]['invoice_id']);
        $this->assertSame($expectedOutstanding, (int) $outstanding[0]['balance']);

        // Consultation exceptions report reconciles insurance + waiver (2 rows)
        $this->getJson('/api/v1/reports/consultation-exceptions?from=2027-01-12&to=2027-01-12')
            ->assertOk()
            ->assertJsonPath('data.totals.insurance_count', 1)
            ->assertJsonPath('data.totals.waiver_count', 1);
    }

    public function test_insured_copay_end_to_end_with_excluded_service_and_signed_form(): void
    {
        $this->freeze('2027-01-13T09:00:00+03:00');

        $consPrice = (int) $this->consultService->default_price; // 50,000
        $fillingPrice = (int) $this->fillingService->default_price;
        $crownService = Service::where('code', 'CRWN-01')->firstOrFail();
        $crownPrice = (int) $crownService->default_price;

        $provider = InsuranceProvider::create([
            'name' => 'Jubilee Copay Dental',
            'contact' => '+256312999000',
            'is_active' => true,
            'covers_consultation' => true,
            'covers_medicines' => true,
            'default_copay_percent' => 20,
        ]);

        // Exclude Crown service via service rule
        \App\Models\InsurerServiceRule::create([
            'insurance_provider_id' => $provider->id,
            'service_id' => $crownService->id,
            'coverage' => \App\Models\InsurerServiceRule::COVERAGE_EXCLUDED,
            'notes' => 'Crowns excluded',
        ]);

        $patient = Patient::create([
            'patient_number' => 'TD-009301',
            'first_name' => 'Rebecca',
            'last_name' => 'Kiconco',
            'date_of_birth' => '1994-06-15',
            'gender' => 'female',
            'phone' => '+256772930001',
            'registered_by' => $this->reception->id,
        ]);

        $policy = PatientInsurance::create([
            'patient_id' => $patient->id,
            'insurance_provider_id' => $provider->id,
            'member_number' => 'JUB-20-881',
            'policy_number' => 'POL-JUB-20',
            'verification_status' => PatientInsurance::VERIFICATION_VERIFIED,
            'verified_by' => $this->reception->id,
            'verified_at' => now(),
            'verification_note' => 'Verified active 20% co-pay plan',
            'is_active' => true,
        ]);

        // 1. Check in walk-in
        Sanctum::actingAs($this->reception);
        $visit = $this->postJson('/api/v1/visits/walk-in', [
            'patient_id' => $patient->id,
            'dentist_id' => $this->dentist->id,
            'reason' => 'Filling and crown review',
        ])->assertCreated()->json('data');

        // 2. Apply consultation insurance (20% co-pay => insurer 40,000, patient co-pay 10,000 -> stays awaiting_consultation_fee)
        $consInsurer = intdiv($consPrice * 80, 100);
        $consCopay = $consPrice - $consInsurer;
        $this->postJson("/api/v1/visits/{$visit['id']}/consultation/insurance-clear", [
            'patient_insurance_id' => $policy->id,
            'card_seen' => true,
        ])->assertOk()
            ->assertJsonPath('data.status', Visit::STATUS_AWAITING_CONSULTATION_FEE)
            ->assertJsonPath('data.consultation_insurance_amount', $consInsurer)
            ->assertJsonPath('data.consultation_balance', $consCopay);

        // Pay consultation co-pay -> clears visit with consultation_cleared_note = 'Insurance co-pay'
        $this->postJson("/api/v1/invoices/{$visit['consultation_invoice_id']}/payments", [
            'amount' => $consCopay,
            'method' => 'cash',
        ])->assertCreated();

        $freshVisit = Visit::findOrFail($visit['id']);
        $this->assertSame(Visit::STATUS_WAITING_FOR_DOCTOR, $freshVisit->status);
        $this->assertSame(Visit::CLEARED_PAYMENT, $freshVisit->consultation_cleared_via);
        $this->assertSame('Insurance co-pay', $freshVisit->consultation_cleared_note);

        // 3. Dentist performs covered filling + excluded crown, sends to billing
        Sanctum::actingAs($this->dentist);
        $this->postJson("/api/v1/visits/{$visit['id']}/start")->assertOk();
        $this->putJson("/api/v1/visits/{$visit['id']}", ['diagnosis' => 'Caries and fracture'])->assertOk();
        $this->postJson("/api/v1/visits/{$visit['id']}/services", [
            'service_id' => $this->fillingService->id,
            'quantity' => 1,
        ])->assertCreated();
        $this->postJson("/api/v1/visits/{$visit['id']}/services", [
            'service_id' => $crownService->id,
            'quantity' => 1,
        ])->assertCreated();
        $this->postJson("/api/v1/visits/{$visit['id']}/send-to-billing")->assertOk();

        // 4. Reception previews & issues treatment bill using CoverageCalculator
        Sanctum::actingAs($this->reception);
        $expectedFillingIns = intdiv($fillingPrice * 80, 100);
        $expectedFillingPat = $fillingPrice - $expectedFillingIns;
        $expectedTreatPat = $expectedFillingPat + $crownPrice; // crown 100% patient

        $this->postJson("/api/v1/visits/{$visit['id']}/billing/preview-coverage", [
            'patient_insurance_id' => $policy->id,
            'discount_amount' => 0,
        ])->assertOk()
            ->assertJsonPath('data.insurer_total', $expectedFillingIns)
            ->assertJsonPath('data.patient_total', $expectedTreatPat);

        $treatInv = $this->postJson("/api/v1/visits/{$visit['id']}/billing/issue", [
            'apply_insurance' => true,
            'patient_insurance_id' => $policy->id,
        ])->assertCreated()->json('data.invoice');

        $this->assertSame($expectedFillingIns, (int) $treatInv['insurance_amount']);
        $this->assertSame($expectedTreatPat, (int) $treatInv['total']);

        // Pay patient's share -> visit completes even before form is signed (non-blocking)
        $this->postJson("/api/v1/invoices/{$treatInv['id']}/payments", [
            'amount' => $expectedTreatPat,
            'method' => 'mobile_money',
        ])->assertCreated();
        $this->assertSame(Visit::STATUS_COMPLETED, Visit::findOrFail($visit['id'])->status);

        // 5. Print Insurance Visit Form PDF and mark as signed
        $this->get("/api/v1/visits/{$visit['id']}/insurance-form/pdf")
            ->assertOk()
            ->assertHeader('content-type', 'application/pdf');

        $this->getJson('/api/v1/insurance-forms?status=unsigned')
            ->assertOk()
            ->assertJsonPath('meta.count', 1);

        $this->postJson("/api/v1/visits/{$visit['id']}/insurance-form/mark-signed", [
            'signer_type' => 'patient',
        ])->assertOk()
            ->assertJsonPath('data.form_status', 'signed');

        $this->getJson('/api/v1/insurance-forms?status=unsigned')
            ->assertOk()
            ->assertJsonPath('meta.count', 0);

        // 6. Reports: cash = ONLY patient co-pays paid, never insurer shares; billed service revenue = full lines
        Sanctum::actingAs($this->accountant);
        $this->getJson('/api/v1/reports/daily-cash-summary?date=2027-01-13')
            ->assertOk()
            ->assertJsonPath('data.total_collected', $consCopay + $expectedTreatPat);

        $this->getJson('/api/v1/reports/consultation-exceptions?from=2027-01-13&to=2027-01-13')
            ->assertOk()
            ->assertJsonPath('data.totals.insurance_count', 0)
            ->assertJsonPath('data.totals.insurance_copay_count', 1)
            ->assertJsonPath('data.totals.insurance_copay_total', $consInsurer);
    }
}
