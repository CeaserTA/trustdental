<?php

namespace Tests\Feature;

use App\Enums\Role;
use App\Models\Appointment;
use App\Models\DentistShift;
use App\Models\InsuranceProvider;
use App\Models\InsuranceVisitForm;
use App\Models\InsurerServiceRule;
use App\Models\Invoice;
use App\Models\InvoiceInsurance;
use App\Models\InvoiceItem;
use App\Models\Patient;
use App\Models\PatientInsurance;
use App\Models\Payment;
use App\Models\Service;
use App\Models\Setting;
use App\Models\User;
use App\Models\Visit;
use App\Services\AppointmentService;
use App\Services\CoverageCalculator;
use Carbon\CarbonImmutable;
use Database\Seeders\BillingSeeder;
use Database\Seeders\WebsiteContentSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Laravel\Sanctum\Sanctum;
use Symfony\Component\HttpKernel\Exception\HttpException;
use Tests\TestCase;

class InsuranceCoverageAndFormTest extends TestCase
{
    use RefreshDatabase;

    private User $admin;
    private User $reception;
    private User $accountant;
    private User $dentist;
    private Patient $adultPatient;
    private Patient $minorPatient;
    private Service $consService;
    private Service $fillingService;
    private Service $crownService;
    private Service $amoxMed;

    protected function setUp(): void
    {
        parent::setUp();
        date_default_timezone_set('UTC');

        $this->seed(WebsiteContentSeeder::class);
        $this->seed(BillingSeeder::class);

        $this->consService = Service::where('code', 'CONS-01')->firstOrFail();
        $this->fillingService = Service::where('code', 'FILL-01')->firstOrFail();
        $this->crownService = Service::where('code', 'CRWN-01')->firstOrFail();
        $this->amoxMed = Service::where('code', 'MED-01')->firstOrFail();

        Setting::updateOrCreate(['key' => 'consultation_fee_required'], ['value' => '1']);
        Setting::updateOrCreate(['key' => 'consultation_service_id'], ['value' => (string) $this->consService->id]);
        Setting::updateOrCreate(['key' => 'patient_adult_age'], ['value' => '18']);

        $this->admin = User::factory()->create(['name' => 'Admin User', 'role' => Role::Admin, 'is_active' => true]);
        $this->reception = User::factory()->create(['name' => 'Reception User', 'role' => Role::Receptionist, 'is_active' => true]);
        $this->accountant = User::factory()->create(['name' => 'Accountant User', 'role' => Role::Accountant, 'is_active' => true]);
        $this->dentist = User::factory()->create(['name' => 'Dr. Coverage', 'role' => Role::Dentist, 'schedule_mode' => 'weekly', 'is_active' => true]);

        foreach ([1, 2, 3, 4, 5, 6] as $day) {
            DentistShift::create([
                'user_id' => $this->dentist->id,
                'weekday' => $day,
                'start_time' => '08:00',
                'end_time' => '17:00',
            ]);
        }

        $this->adultPatient = Patient::create([
            'patient_number' => 'TD-008501',
            'first_name' => 'Grace',
            'last_name' => 'Namukasa',
            'date_of_birth' => '1992-05-12',
            'gender' => 'female',
            'phone' => '+256772850001',
            'registered_by' => $this->admin->id,
        ]);

        $this->minorPatient = Patient::create([
            'patient_number' => 'TD-008502',
            'first_name' => 'Junior',
            'last_name' => 'Kato',
            'date_of_birth' => '2015-08-20', // 11 years old in 2027
            'gender' => 'male',
            'phone' => '+256772850002',
            'registered_by' => $this->admin->id,
        ]);
    }

    private function freeze(string $kampala): void
    {
        $this->travelTo(CarbonImmutable::parse($kampala));
    }

    private function makeVerifiedPolicy(
        Patient $patient,
        InsuranceProvider $provider,
        array $overrides = []
    ): PatientInsurance {
        return PatientInsurance::create(array_merge([
            'patient_id' => $patient->id,
            'insurance_provider_id' => $provider->id,
            'member_number' => 'MEM-' . $patient->id . '-' . $provider->id,
            'policy_number' => 'POL-2027-01',
            'scheme_name' => 'Corporate Dental',
            'employer_name' => 'Uganda Breweries',
            'relationship_to_principal' => PatientInsurance::REL_SELF,
            'verification_status' => PatientInsurance::VERIFICATION_VERIFIED,
            'verified_by' => $this->reception->id,
            'verified_at' => now(),
            'verification_note' => 'Verified active policy',
            'is_active' => true,
        ], $overrides));
    }

    private function checkInVisit(Patient $patient, string $kampalaStart = '2027-03-10T09:00:00+03:00'): Visit
    {
        $start = CarbonImmutable::parse($kampalaStart);
        $appt = Appointment::create([
            'patient_id' => $patient->id,
            'dentist_id' => $this->dentist->id,
            'starts_at' => AppointmentService::calendarInput($start->toIso8601String()),
            'ends_at' => AppointmentService::calendarInput($start->addMinutes(30)->toIso8601String()),
            'status' => 'scheduled',
            'reason' => 'Dental check-up',
            'created_by' => $this->reception->id,
        ]);

        Sanctum::actingAs($this->reception);
        $res = $this->postJson("/api/v1/appointments/{$appt->id}/check-in")->assertCreated();

        return Visit::findOrFail($res->json('data.id'));
    }

    public function test_coverage_calculator_table_rules_rounding_precedence_and_discount_cap(): void
    {
        $this->freeze('2027-03-10T10:00:00+03:00');
        $calc = app(CoverageCalculator::class);

        $provider = InsuranceProvider::create([
            'name' => 'Table Test Insurer',
            'contact' => '+256414700001',
            'is_active' => true,
            'default_copay_percent' => 20,
            'covers_consultation' => true,
            'covers_medicines' => true,
        ]);

        // Table cases: [copay_override, unit_price, expected_insurer, expected_patient]
        $copayCases = [
            '0% copay' => [0, 150000, 150000, 0],
            '20% provider default' => [null, 150000, 120000, 30000],
            '100% copay' => [100, 150000, 0, 150000],
            '15% override with floor rounding remainder' => [15, 33333, 28333, 5000], // floor(33333*85/100)=28333, pat=5000
            '33% override rounding' => [33, 10001, 6700, 3301], // floor(10001*67/100)=6700, pat=3301
        ];

        foreach ($copayCases as $label => [$override, $price, $expIns, $expPat]) {
            $policy = $this->makeVerifiedPolicy($this->adultPatient, $provider, [
                'member_number' => 'TBL-' . md5($label),
                'copay_percent_override' => $override,
            ]);
            $res = $calc->calculate($policy, [
                ['service_id' => $this->fillingService->id, 'description' => 'Filling', 'quantity' => 1, 'unit_price' => $price],
            ], 0);
            $this->assertSame($expIns, $res['insurer_total'], $label);
            $this->assertSame($expPat, $res['patient_total'], $label);
            $this->assertSame($price, $res['insurer_total'] + $res['patient_total'], $label);
            $policy->delete();
        }

        // Category excluded + specific service rule overriding category rule
        InsurerServiceRule::create([
            'insurance_provider_id' => $provider->id,
            'category' => $this->crownService->category,
            'coverage' => InsurerServiceRule::COVERAGE_EXCLUDED,
        ]);
        $policy = $this->makeVerifiedPolicy($this->adultPatient, $provider, ['copay_percent_override' => 20]);

        $catExcluded = $calc->calculate($policy, [
            ['service_id' => $this->crownService->id, 'description' => 'Crown', 'quantity' => 1, 'unit_price' => 650000],
        ]);
        $this->assertSame(InvoiceItem::COVERAGE_EXCLUDED, $catExcluded['lines'][0]['coverage_status']);
        $this->assertSame(0, $catExcluded['insurer_total']);
        $this->assertSame(650000, $catExcluded['patient_total']);

        // Specific service rule -> covered beats category exclusion
        $svcRule = InsurerServiceRule::create([
            'insurance_provider_id' => $provider->id,
            'service_id' => $this->crownService->id,
            'coverage' => InsurerServiceRule::COVERAGE_COVERED,
        ]);
        $svcWins = $calc->calculate($policy, [
            ['service_id' => $this->crownService->id, 'description' => 'Crown', 'quantity' => 1, 'unit_price' => 650000],
        ]);
        $this->assertSame(InvoiceItem::COVERAGE_COVERED, $svcWins['lines'][0]['coverage_status']);
        $this->assertSame(520000, $svcWins['insurer_total']);
        $this->assertSame(130000, $svcWins['patient_total']);
        $svcRule->delete();

        // Provider defaults: consultation not covered & medicines not covered
        $provider->update(['covers_consultation' => false, 'covers_medicines' => false]);
        $mixed = $calc->calculate($policy->fresh('provider'), [
            ['service_id' => $this->consService->id, 'description' => 'Consultation', 'quantity' => 1, 'unit_price' => 50000],
            ['service_id' => $this->fillingService->id, 'description' => 'Filling', 'quantity' => 1, 'unit_price' => 100000],
            ['service_id' => $this->amoxMed->id, 'description' => 'Amoxicillin', 'quantity' => 10, 'unit_price' => 1000],
        ], 10000);

        $this->assertSame(InvoiceItem::COVERAGE_EXCLUDED, $mixed['lines'][0]['coverage_status']); // consultation excluded
        $this->assertSame(InvoiceItem::COVERAGE_COVERED, $mixed['lines'][1]['coverage_status']);  // filling covered (80k ins, 20k pat)
        $this->assertSame(InvoiceItem::COVERAGE_EXCLUDED, $mixed['lines'][2]['coverage_status']); // medicine excluded (10k pat)
        $this->assertSame(160000, $mixed['subtotal']);
        $this->assertSame(80000, $mixed['insurer_total']);
        $this->assertSame(80000, $mixed['patient_share_before_discount']);
        $this->assertSame(70000, $mixed['patient_total']); // 80k - 10k discount
        $this->assertSame(
            $mixed['insurer_total'],
            collect($mixed['lines'])->sum('insurer_amount')
        );
        $this->assertSame(
            $mixed['patient_share_before_discount'],
            collect($mixed['lines'])->sum('patient_amount')
        );

        // Discount exceeding patient's share (80,000) -> 422
        try {
            $calc->calculate($policy->fresh('provider'), [
                ['service_id' => $this->fillingService->id, 'description' => 'Filling', 'quantity' => 1, 'unit_price' => 100000],
            ], 25000); // patient share is 20,000
            $this->fail('Expected 422 when discount exceeds patient share.');
        } catch (HttpException $e) {
            $this->assertSame(422, $e->getStatusCode());
        }

        // Eligibility gates: unverified, expired (Kampala), inactive all throw 422
        foreach ([
            ['verification_status' => PatientInsurance::VERIFICATION_UNVERIFIED],
            ['valid_to' => '2027-03-09'],
            ['is_active' => false],
        ] as $bad) {
            $badPolicy = $this->makeVerifiedPolicy($this->adultPatient, $provider, array_merge(['member_number' => 'BAD-' . uniqid()], $bad));
            try {
                $calc->calculate($badPolicy, [
                    ['service_id' => $this->fillingService->id, 'description' => 'Filling', 'quantity' => 1, 'unit_price' => 100000],
                ]);
                $this->fail('Expected 422 for ineligible policy.');
            } catch (HttpException $e) {
                $this->assertSame(422, $e->getStatusCode());
            }
        }
    }

    public function test_consultation_copay_card_seen_remove_insurance_and_exceptions_report(): void
    {
        $this->freeze('2027-03-10T09:00:00+03:00');

        $copayProvider = InsuranceProvider::create([
            'name' => 'Copay Consult Co',
            'contact' => '+256414700002',
            'is_active' => true,
            'default_copay_percent' => 20,
            'covers_consultation' => true,
        ]);
        $noConsultProvider = InsuranceProvider::create([
            'name' => 'No Consult Co',
            'contact' => '+256414700003',
            'is_active' => true,
            'default_copay_percent' => 0,
            'covers_consultation' => false,
        ]);
        $fullProvider = InsuranceProvider::create([
            'name' => 'Full Cover Co',
            'contact' => '+256414700004',
            'is_active' => true,
            'default_copay_percent' => 0,
            'covers_consultation' => true,
        ]);

        $copayPolicy = $this->makeVerifiedPolicy($this->adultPatient, $copayProvider);
        $noConsultPolicy = $this->makeVerifiedPolicy($this->adultPatient, $noConsultProvider);
        $fullPolicy = $this->makeVerifiedPolicy($this->minorPatient, $fullProvider);

        $visit = $this->checkInVisit($this->adultPatient, '2027-03-10T09:30:00+03:00');
        Sanctum::actingAs($this->reception);

        // Missing card_seen -> 422
        $this->postJson("/api/v1/visits/{$visit->id}/consultation/insurance-clear", [
            'patient_insurance_id' => $copayPolicy->id,
        ])->assertStatus(422);

        // Non-covering consultation -> 422 exact message
        $this->postJson("/api/v1/visits/{$visit->id}/consultation/insurance-clear", [
            'patient_insurance_id' => $noConsultPolicy->id,
            'card_seen' => true,
        ])->assertStatus(422)
            ->assertJsonPath('message', 'Consultation is not covered by this insurer; the patient pays the full fee.');

        // Apply 20% co-pay policy -> stays awaiting_consultation_fee with insurer 40,000 and patient co-pay 10,000
        $this->postJson("/api/v1/visits/{$visit->id}/consultation/insurance-clear", [
            'patient_insurance_id' => $copayPolicy->id,
            'card_seen' => true,
        ])->assertOk()
            ->assertJsonPath('data.status', Visit::STATUS_AWAITING_CONSULTATION_FEE)
            ->assertJsonPath('data.consultation_insurance_amount', 40000)
            ->assertJsonPath('data.consultation_balance', 10000);

        $this->assertDatabaseHas('invoice_insurance', [
            'invoice_id' => $visit->consultation_invoice_id,
            'provider_name' => 'Copay Consult Co',
            'copay_percent' => 20,
            'mode' => 'computed',
        ]);

        // Remove insurance while unpaid -> restores full 50,000 and deletes snapshot
        $this->postJson("/api/v1/visits/{$visit->id}/consultation/remove-insurance", [
            'reason' => 'Patient switching to cash',
        ])->assertOk()
            ->assertJsonPath('data.consultation_insurance_amount', 0)
            ->assertJsonPath('data.consultation_balance', 50000);
        $this->assertDatabaseMissing('invoice_insurance', ['invoice_id' => $visit->consultation_invoice_id]);
        $this->assertDatabaseHas('audit_logs', ['action' => 'consultation_insurance_removed', 'auditable_id' => $visit->id]);

        // Re-apply 20% co-pay and pay the 10,000 co-pay -> clears visit with note 'Insurance co-pay'
        $this->postJson("/api/v1/visits/{$visit->id}/consultation/insurance-clear", [
            'patient_insurance_id' => $copayPolicy->id,
            'card_seen' => true,
        ])->assertOk();

        // New payment with method = 'insurance' MUST be rejected with 422
        $this->postJson("/api/v1/invoices/{$visit->consultation_invoice_id}/payments", [
            'amount' => 10000,
            'method' => 'insurance',
        ])->assertStatus(422)
            ->assertJsonPath('message', 'Insurer payments are recorded as insurer remittances.');

        // Pay co-pay with cash -> clears visit
        $this->postJson("/api/v1/invoices/{$visit->consultation_invoice_id}/payments", [
            'amount' => 10000,
            'method' => 'cash',
        ])->assertCreated();

        $visit->refresh();
        $this->assertSame(Visit::STATUS_WAITING_FOR_DOCTOR, $visit->status);
        $this->assertSame(Visit::CLEARED_PAYMENT, $visit->consultation_cleared_via);
        $this->assertSame('Insurance co-pay', $visit->consultation_cleared_note);

        // Cannot remove insurance after payment / clearance (409)
        $this->postJson("/api/v1/visits/{$visit->id}/consultation/remove-insurance", [
            'reason' => 'Too late',
        ])->assertStatus(409);

        // Second visit with 0% co-pay clears immediately (cleared_via 'insurance')
        $visit2 = $this->checkInVisit($this->minorPatient, '2027-03-10T10:30:00+03:00');
        $this->postJson("/api/v1/visits/{$visit2->id}/consultation/insurance-clear", [
            'patient_insurance_id' => $fullPolicy->id,
            'card_seen' => true,
        ])->assertOk()
            ->assertJsonPath('data.status', Visit::STATUS_WAITING_FOR_DOCTOR)
            ->assertJsonPath('data.consultation_cleared_via', Visit::CLEARED_INSURANCE);

        // Consultation exceptions report lists ONLY 100%-covered clearance in rows + reports co-pay total
        Sanctum::actingAs($this->accountant);
        $this->getJson('/api/v1/reports/consultation-exceptions?from=2027-03-10&to=2027-03-10')
            ->assertOk()
            ->assertJsonCount(1, 'data.rows')
            ->assertJsonPath('data.totals.insurance_count', 1)
            ->assertJsonPath('data.totals.insurance_total', 50000)
            ->assertJsonPath('data.totals.insurance_copay_count', 1)
            ->assertJsonPath('data.totals.insurance_copay_total', 40000);
    }

    public function test_preview_equals_issue_snapshot_immutability_overrides_and_reports(): void
    {
        $this->freeze('2027-03-11T09:00:00+03:00');

        $provider = InsuranceProvider::create([
            'name' => 'Snapshot Insurer',
            'contact' => '+256414700005',
            'is_active' => true,
            'default_copay_percent' => 25,
            'covers_consultation' => true,
            'covers_medicines' => false,
        ]);
        $policy = $this->makeVerifiedPolicy($this->adultPatient, $provider, [
            'member_number' => 'SNAP-ORIGINAL-01',
            'policy_number' => 'POL-ORIG',
        ]);

        // Set up a visit ready_for_billing
        $visit = $this->checkInVisit($this->adultPatient, '2027-03-11T09:30:00+03:00');
        Sanctum::actingAs($this->reception);
        $this->postJson("/api/v1/invoices/{$visit->consultation_invoice_id}/payments", [
            'amount' => 50000,
            'method' => 'cash',
        ])->assertCreated();

        Sanctum::actingAs($this->dentist);
        $this->postJson("/api/v1/visits/{$visit->id}/start")->assertOk();
        $this->putJson("/api/v1/visits/{$visit->id}", ['diagnosis' => 'Caries'])->assertOk();
        $this->postJson("/api/v1/visits/{$visit->id}/services", [
            'service_id' => $this->fillingService->id,
            'quantity' => 1,
        ])->assertCreated();
        $this->postJson("/api/v1/visits/{$visit->id}/prescription/items", [
            'service_id' => $this->amoxMed->id,
            'dose' => '1 cap',
            'frequency' => 'TID',
            'quantity' => 10,
            'supplied_by_clinic' => true,
        ])->assertCreated();
        $this->postJson("/api/v1/visits/{$visit->id}/send-to-billing")->assertOk();

        // Receptionist cannot pass arbitrary manual insurance amount (403)
        Sanctum::actingAs($this->reception);
        $this->postJson("/api/v1/visits/{$visit->id}/billing/issue", [
            'insurance_mode' => 'manual',
            'manual_reason' => 'Trying manual as receptionist',
            'insurance_amount' => 50000,
            'insurance_provider_name' => 'Snapshot Insurer',
        ])->assertForbidden();

        // Receptionist switching insurance off without reason -> 422
        $this->postJson("/api/v1/visits/{$visit->id}/billing/issue", [
            'apply_insurance' => false,
        ])->assertStatus(422);

        // Preview coverage matches issued bill exactly
        $preview = $this->postJson("/api/v1/visits/{$visit->id}/billing/preview-coverage", [
            'patient_insurance_id' => $policy->id,
            'discount_amount' => 5000,
        ])->assertOk()->json('data');

        $issued = $this->postJson("/api/v1/visits/{$visit->id}/billing/issue", [
            'apply_insurance' => true,
            'patient_insurance_id' => $policy->id,
            'discount_amount' => 5000,
            'discount_reason' => 'Courtesy',
            'card_seen' => true,
        ])->assertCreated()->json('data.invoice');

        $this->assertSame($preview['insurer_total'], (int) $issued['insurance_amount']);
        $this->assertSame($preview['patient_total'], (int) $issued['total']);
        $this->assertSame('SNAP-ORIGINAL-01', $issued['insurance_snapshot']['member_number']);

        // Mutating policy & provider AFTER billing NEVER changes stored invoice_insurance snapshot
        $policy->update(['member_number' => 'MUTATED-999', 'copay_percent_override' => 50]);
        $provider->update(['name' => 'Renamed Insurer']);

        $snap = InvoiceInsurance::where('invoice_id', $issued['id'])->firstOrFail();
        $this->assertSame('SNAP-ORIGINAL-01', $snap->member_number);
        $this->assertSame('Snapshot Insurer', $snap->provider_name);
        $this->assertSame(25, $snap->copay_percent);

        // Manual override works for Accountant on manual invoice with reason, rejected without reason, rejected for Receptionist
        Sanctum::actingAs($this->reception);
        $this->postJson('/api/v1/invoices', [
            'patient_id' => $this->adultPatient->id,
            'insurance_mode' => 'manual',
            'manual_reason' => 'Receptionist attempt',
            'insurance_amount' => 20000,
            'insurance_provider_name' => 'Snapshot Insurer',
            'items' => [['service_id' => $this->fillingService->id, 'description' => 'Filling', 'quantity' => 1, 'unit_price' => 100000]],
        ])->assertForbidden();

        Sanctum::actingAs($this->accountant);
        $this->postJson('/api/v1/invoices', [
            'patient_id' => $this->adultPatient->id,
            'insurance_mode' => 'manual',
            'insurance_amount' => 20000,
            'insurance_provider_name' => 'Snapshot Insurer',
            'items' => [['service_id' => $this->fillingService->id, 'description' => 'Filling', 'quantity' => 1, 'unit_price' => 100000]],
        ])->assertStatus(422);

        $manualInv = $this->postJson('/api/v1/invoices', [
            'patient_id' => $this->adultPatient->id,
            'insurance_mode' => 'manual',
            'manual_reason' => 'Special corporate cap agreed',
            'insurance_amount' => 20000,
            'insurance_provider_name' => 'Snapshot Insurer',
            'items' => [['service_id' => $this->fillingService->id, 'description' => 'Filling', 'quantity' => 1, 'unit_price' => 100000]],
        ])->assertCreated()->json('data');
        $this->assertSame('manual', $manualInv['insurance_snapshot']['mode']);
        $this->assertSame('Special corporate cap agreed', $manualInv['insurance_snapshot']['manual_reason']);

        // Pre-existing legacy DB payment with method='insurance' is still included in cash reports,
        // while invoice insurance_amount is NEVER counted as cash!
        Payment::create([
            'receipt_number' => 'RCP-LEGACY-INS',
            'invoice_id' => $manualInv['id'],
            'patient_id' => $this->adultPatient->id,
            'amount' => 15000,
            'method' => 'insurance',
            'paid_at' => now(),
            'received_by' => $this->accountant->id,
        ]);

        $daily = $this->getJson('/api/v1/reports/daily-cash-summary?date=2027-03-11')->assertOk()->json('data');
        // Cash = 50,000 consultation cash + 15,000 legacy insurance payment = 65,000 (NOT the invoice insurer_total!)
        $this->assertSame(65000, $daily['total_collected']);
        $this->assertSame(15000, $daily['insurance_collected']);
    }

    public function test_insurance_visit_form_lifecycle_minor_guardian_hash_mismatch_scan_void_and_roles(): void
    {
        Storage::fake('local');
        $this->freeze('2027-03-12T10:00:00+03:00');

        $provider = InsuranceProvider::create([
            'name' => 'Form Test Insurer',
            'contact' => '+256414700006',
            'is_active' => true,
            'default_copay_percent' => 0,
            'covers_consultation' => true,
        ]);
        $minorPolicy = $this->makeVerifiedPolicy($this->minorPatient, $provider, [
            'relationship_to_principal' => PatientInsurance::REL_CHILD,
            'principal_name' => 'Kato Senior',
            'principal_member_number' => 'PRIN-001',
        ]);

        // Uninsured visit -> form not needed, PDF returns 409
        $uninsuredVisit = $this->checkInVisit($this->adultPatient, '2027-03-12T09:00:00+03:00');
        Sanctum::actingAs($this->reception);
        $this->getJson("/api/v1/visits/{$uninsuredVisit->id}/insurance-form")
            ->assertOk()
            ->assertJsonPath('data.needed', false);
        $this->get("/api/v1/visits/{$uninsuredVisit->id}/insurance-form/pdf")->assertStatus(409);
        $this->postJson("/api/v1/visits/{$uninsuredVisit->id}/insurance-form/mark-signed", [
            'signer_type' => 'patient',
        ])->assertStatus(409);

        // Insured minor visit
        $visit = $this->checkInVisit($this->minorPatient, '2027-03-12T09:30:00+03:00');
        $this->postJson("/api/v1/visits/{$visit->id}/consultation/insurance-clear", [
            'patient_insurance_id' => $minorPolicy->id,
            'card_seen' => true,
        ])->assertOk();

        // Dentist gets 403 on ALL form endpoints
        Sanctum::actingAs($this->dentist);
        $this->getJson("/api/v1/visits/{$visit->id}/insurance-form")->assertForbidden();
        $this->get("/api/v1/visits/{$visit->id}/insurance-form/pdf")->assertForbidden();
        $this->postJson("/api/v1/visits/{$visit->id}/insurance-form/mark-signed", ['signer_type' => 'guardian'])->assertForbidden();
        $this->getJson('/api/v1/insurance-forms?status=unsigned')->assertForbidden();

        // Receptionist prints form -> creates IVF-000001 (pending_signature)
        Sanctum::actingAs($this->reception);
        $this->get("/api/v1/visits/{$visit->id}/insurance-form/pdf")
            ->assertOk()
            ->assertHeader('content-type', 'application/pdf');

        $form = InsuranceVisitForm::where('visit_id', $visit->id)->firstOrFail();
        $this->assertSame('IVF-000001', $form->form_number);
        $this->assertSame(InsuranceVisitForm::STATUS_PENDING_SIGNATURE, $form->status);
        $firstHash = $form->snapshot['totals_hash'];

        // Unsigned list includes this visit
        $this->getJson('/api/v1/insurance-forms?status=unsigned')
            ->assertOk()
            ->assertJsonPath('meta.count', 1)
            ->assertJsonPath('data.0.visit_id', $visit->id)
            ->assertJsonPath('data.0.form_number', 'IVF-000001');

        // Dentist completes treatment and Receptionist issues treatment bill -> hash changes!
        Sanctum::actingAs($this->dentist);
        $this->postJson("/api/v1/visits/{$visit->id}/start")->assertOk();
        $this->putJson("/api/v1/visits/{$visit->id}", ['diagnosis' => 'Routine filling'])->assertOk();
        $this->postJson("/api/v1/visits/{$visit->id}/services", [
            'service_id' => $this->fillingService->id,
            'quantity' => 1,
        ])->assertCreated();
        $this->postJson("/api/v1/visits/{$visit->id}/send-to-billing")->assertOk();

        Sanctum::actingAs($this->reception);
        $this->postJson("/api/v1/visits/{$visit->id}/billing/issue", [
            'apply_insurance' => true,
            'patient_insurance_id' => $minorPolicy->id,
        ])->assertCreated();

        // Missing signed form does NOT block visit completion (0% co-pay already completed visit!)
        $this->assertSame(Visit::STATUS_COMPLETED, Visit::findOrFail($visit->id)->status);

        // Attempting mark-signed before reprinting -> 409 exact message
        $this->postJson("/api/v1/visits/{$visit->id}/insurance-form/mark-signed", [
            'signer_type' => 'guardian',
            'guardian_name' => 'Kato Senior',
            'guardian_relationship' => 'Father',
            'guardian_phone' => '0772123456',
        ])->assertStatus(409)
            ->assertJsonPath('message', 'The bill changed after this form was printed. Print it again.');

        // Reprinting regenerates snapshot on the same pending IVF-000001 with new hash
        $this->get("/api/v1/visits/{$visit->id}/insurance-form/pdf")->assertOk();
        $form->refresh();
        $this->assertSame('IVF-000001', $form->form_number);
        $this->assertNotSame($firstHash, $form->snapshot['totals_hash']);

        // Minor cannot sign as 'patient' -> 422
        $this->postJson("/api/v1/visits/{$visit->id}/insurance-form/mark-signed", [
            'signer_type' => 'patient',
        ])->assertStatus(422);

        // Future signed_at rejected -> 422
        $this->postJson("/api/v1/visits/{$visit->id}/insurance-form/mark-signed", [
            'signer_type' => 'guardian',
            'guardian_name' => 'Kato Senior',
            'guardian_relationship' => 'Father',
            'guardian_phone' => '0772123456',
            'signed_at' => '2027-03-13',
        ])->assertStatus(422);

        // Bad scan MIME (text file disguised as .png) rejected -> 422
        $badFile = UploadedFile::fake()->createWithContent('fake.png', 'plain text not an image');
        $this->post("/api/v1/visits/{$visit->id}/insurance-form/mark-signed", [
            'signer_type' => 'guardian',
            'guardian_name' => 'Kato Senior',
            'guardian_relationship' => 'Father',
            'guardian_phone' => '0772123456',
            'scan' => $badFile,
        ], ['Accept' => 'application/json'])->assertStatus(422);

        // Valid guardian sign + valid PNG scan stored privately
        $validPng = UploadedFile::fake()->image('signed-form.png', 200, 200);
        $this->post("/api/v1/visits/{$visit->id}/insurance-form/mark-signed", [
            'signer_type' => 'guardian',
            'guardian_name' => 'Kato Senior',
            'guardian_relationship' => 'Father',
            'guardian_phone' => '0772123456',
            'scan' => $validPng,
        ], ['Accept' => 'application/json'])
            ->assertOk()
            ->assertJsonPath('data.form_status', 'signed')
            ->assertJsonPath('form.guardian_phone', '+256772123456')
            ->assertJsonPath('form.has_scan', true);

        $form->refresh();
        $this->assertStringStartsWith('private/insurance-forms/', (string) $form->scan_path);
        Storage::disk('local')->assertExists((string) $form->scan_path);

        // Accountant can view form & download scan, but cannot mark-signed or void
        Sanctum::actingAs($this->accountant);
        $this->get("/api/v1/insurance-forms/{$form->id}/scan")->assertOk();
        $this->postJson("/api/v1/visits/{$visit->id}/insurance-form/void", ['reason' => 'No access'])->assertForbidden();

        // Dentist blocked from scan download
        Sanctum::actingAs($this->dentist);
        $this->get("/api/v1/insurance-forms/{$form->id}/scan")->assertForbidden();

        // Admin voids signed form -> printing creates a fresh IVF-000002
        Sanctum::actingAs($this->admin);
        $this->postJson("/api/v1/visits/{$visit->id}/insurance-form/void", [
            'reason' => 'Wrong guardian relationship recorded',
        ])->assertOk()
            ->assertJsonPath('data.form_status', 'not_printed');

        $this->assertSame(InsuranceVisitForm::STATUS_VOID, $form->fresh()->status);

        $this->get("/api/v1/visits/{$visit->id}/insurance-form/pdf")->assertOk();
        $newForm = InsuranceVisitForm::where('visit_id', $visit->id)
            ->where('status', InsuranceVisitForm::STATUS_PENDING_SIGNATURE)
            ->firstOrFail();
        $this->assertSame('IVF-000002', $newForm->form_number);

        // Declaration text edit increments insurance_declaration_version
        $this->getJson('/api/v1/settings')
            ->assertOk()
            ->assertJsonPath('data.insurance_declaration_version', 1);

        $this->putJson('/api/v1/settings', [
            'insurance_declaration_text' => 'Updated clinic declaration text confirmed by legal counsel for insured patients.',
        ])->assertOk()
            ->assertJsonPath('data.insurance_declaration_version', 2);
    }
}
