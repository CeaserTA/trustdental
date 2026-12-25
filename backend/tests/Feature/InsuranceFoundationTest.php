<?php

namespace Tests\Feature;

use App\Enums\Role;
use App\Models\Appointment;
use App\Models\BookingRequest;
use App\Models\DentistShift;
use App\Models\InsuranceProvider;
use App\Models\InsurerServiceRule;
use App\Models\Invoice;
use App\Models\Patient;
use App\Models\PatientInsurance;
use App\Models\Service;
use App\Models\Setting;
use App\Models\User;
use App\Models\Visit;
use App\Services\AppointmentService;
use App\Services\RuleResolver;
use Carbon\CarbonImmutable;
use Database\Seeders\BillingSeeder;
use Database\Seeders\WebsiteContentSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Schema;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class InsuranceFoundationTest extends TestCase
{
    use RefreshDatabase;

    private User $admin;
    private User $reception;
    private User $accountant;
    private User $dentist;
    private Patient $patient;
    private InsuranceProvider $uap;
    private InsuranceProvider $jubilee;
    private Service $consService;
    private Service $fillingService;
    private Service $crownService;

    protected function setUp(): void
    {
        parent::setUp();
        date_default_timezone_set('UTC');

        $this->seed(WebsiteContentSeeder::class);
        $this->seed(BillingSeeder::class);

        $this->consService = Service::where('code', 'CONS-01')->firstOrFail();
        $this->fillingService = Service::where('code', 'FILL-01')->firstOrFail();
        $this->crownService = Service::where('code', 'CRWN-01')->firstOrFail();

        Setting::updateOrCreate(['key' => 'consultation_fee_required'], ['value' => '1']);
        Setting::updateOrCreate(['key' => 'consultation_service_id'], ['value' => (string) $this->consService->id]);

        $this->admin = User::factory()->create(['name' => 'Admin User', 'role' => Role::Admin, 'is_active' => true]);
        $this->reception = User::factory()->create(['name' => 'Reception User', 'role' => Role::Receptionist, 'is_active' => true]);
        $this->accountant = User::factory()->create(['name' => 'Accountant User', 'role' => Role::Accountant, 'is_active' => true]);
        $this->dentist = User::factory()->create(['name' => 'Dr. One', 'role' => Role::Dentist, 'schedule_mode' => 'weekly', 'is_active' => true]);

        foreach ([1, 2, 3, 4, 5, 6] as $day) {
            DentistShift::create([
                'user_id' => $this->dentist->id,
                'weekday' => $day,
                'start_time' => '08:00',
                'end_time' => '17:00',
            ]);
        }

        $this->uap = InsuranceProvider::where('name', 'UAP Old Mutual Uganda')->firstOrFail();
        $this->jubilee = InsuranceProvider::where('name', 'Jubilee Health Insurance')->firstOrFail();

        $this->patient = Patient::create([
            'patient_number' => 'TD-008001',
            'first_name' => 'Sarah',
            'last_name' => 'Achieng',
            'date_of_birth' => '1993-04-10',
            'gender' => 'female',
            'phone' => '+256772800001',
            'registered_by' => $this->admin->id,
        ]);
    }

    private function freeze(string $kampala): void
    {
        $this->travelTo(CarbonImmutable::parse($kampala));
    }

    private function checkInVisit(string $kampalaStart = '2027-02-10T10:00:00+03:00', ?Patient $patient = null): Visit
    {
        $p = $patient ?? $this->patient;
        $start = CarbonImmutable::parse($kampalaStart);
        $appt = Appointment::create([
            'patient_id' => $p->id,
            'dentist_id' => $this->dentist->id,
            'starts_at' => AppointmentService::calendarInput($start->toIso8601String()),
            'ends_at' => AppointmentService::calendarInput($start->addMinutes(30)->toIso8601String()),
            'status' => 'scheduled',
            'reason' => 'Check-up',
            'created_by' => $this->reception->id,
        ]);

        Sanctum::actingAs($this->reception);
        $res = $this->postJson("/api/v1/appointments/{$appt->id}/check-in")->assertCreated();

        return Visit::findOrFail($res->json('data.id'));
    }

    public function test_policy_eligibility_matrix_respects_kampala_dates(): void
    {
        // 00:30 EAT on 2027-02-10 is 21:30 UTC on 2027-02-09
        $this->freeze('2027-02-10T00:30:00+03:00');

        $inactiveProvider = InsuranceProvider::create([
            'name' => 'Dormant Insurer',
            'contact' => '+256414000999',
            'is_active' => false,
        ]);

        $inactivePolicy = PatientInsurance::create([
            'patient_id' => $this->patient->id,
            'insurance_provider_id' => $this->uap->id,
            'member_number' => 'UAP-INACTIVE',
            'verification_status' => 'verified',
            'is_active' => false,
        ]);
        $this->assertFalse($inactivePolicy->eligibility()['eligible']);
        $this->assertSame('inactive_policy', $inactivePolicy->eligibility()['reason']);

        $inactiveProvPolicy = PatientInsurance::create([
            'patient_id' => $this->patient->id,
            'insurance_provider_id' => $inactiveProvider->id,
            'member_number' => 'DORM-01',
            'verification_status' => 'verified',
            'is_active' => true,
        ]);
        $this->assertFalse($inactiveProvPolicy->eligibility()['eligible']);
        $this->assertSame('inactive_provider', $inactiveProvPolicy->eligibility()['reason']);

        $blankMember = PatientInsurance::create([
            'patient_id' => $this->patient->id,
            'insurance_provider_id' => $this->uap->id,
            'member_number' => '',
            'verification_status' => 'unverified',
            'is_active' => true,
        ]);
        $this->assertTrue($blankMember->memberNumberMissing());
        $this->assertSame('member_number_missing', $blankMember->eligibility()['reason']);

        $unverified = PatientInsurance::create([
            'patient_id' => $this->patient->id,
            'insurance_provider_id' => $this->jubilee->id,
            'member_number' => 'JUB-UNV',
            'verification_status' => 'unverified',
            'is_active' => true,
        ]);
        $this->assertSame('unverified', $unverified->eligibility()['reason']);

        $rejected = PatientInsurance::create([
            'patient_id' => $this->patient->id,
            'insurance_provider_id' => $this->jubilee->id,
            'member_number' => 'JUB-REJ',
            'verification_status' => 'rejected',
            'is_active' => true,
        ]);
        $this->assertSame('rejected', $rejected->eligibility()['reason']);

        // Expired yesterday (2027-02-09) in Kampala even though UTC is still 2027-02-09
        $expired = PatientInsurance::create([
            'patient_id' => $this->patient->id,
            'insurance_provider_id' => $this->jubilee->id,
            'member_number' => 'JUB-EXP',
            'verification_status' => 'verified',
            'valid_from' => '2026-01-01',
            'valid_to' => '2027-02-09',
            'is_active' => true,
        ]);
        $this->assertSame('expired', $expired->eligibility()['reason']);

        // Not yet valid (starts tomorrow 2027-02-11)
        $notYetValid = PatientInsurance::create([
            'patient_id' => $this->patient->id,
            'insurance_provider_id' => $this->jubilee->id,
            'member_number' => 'JUB-FUT',
            'verification_status' => 'verified',
            'valid_from' => '2027-02-11',
            'valid_to' => '2027-12-31',
            'is_active' => true,
        ]);
        $this->assertSame('not_yet_valid', $notYetValid->eligibility()['reason']);

        // Valid today (inclusive boundary on both valid_from and valid_to)
        $valid = PatientInsurance::create([
            'patient_id' => $this->patient->id,
            'insurance_provider_id' => $this->uap->id,
            'member_number' => 'UAP-OK',
            'verification_status' => 'verified',
            'valid_from' => '2027-02-10',
            'valid_to' => '2027-02-10',
            'is_active' => true,
        ]);
        $this->assertTrue($valid->eligibility()['eligible']);
        $this->assertNull($valid->eligibility()['reason']);
    }

    public function test_verification_rules_edit_reset_one_active_policy_and_legacy_blank_handling(): void
    {
        $this->freeze('2027-02-10T09:00:00+03:00');
        Sanctum::actingAs($this->reception);

        // Blank member number rejected on create
        $this->postJson("/api/v1/patients/{$this->patient->id}/insurances", [
            'insurance_provider_id' => $this->uap->id,
            'member_number' => '   ',
        ])->assertStatus(422);

        // Inactive provider rejected on create
        $inactiveProvider = InsuranceProvider::create([
            'name' => 'Closed Insurer',
            'contact' => '+256414000111',
            'is_active' => false,
        ]);
        $this->postJson("/api/v1/patients/{$this->patient->id}/insurances", [
            'insurance_provider_id' => $inactiveProvider->id,
            'member_number' => 'CL-100',
        ])->assertStatus(422);

        // Valid policy creation
        $policy = $this->postJson("/api/v1/patients/{$this->patient->id}/insurances", [
            'insurance_provider_id' => $this->uap->id,
            'member_number' => 'UAP-5001',
            'policy_number' => 'POL-889',
            'scheme_name' => 'Corporate Plus',
            'relationship_to_principal' => 'spouse',
            'principal_name' => 'John Achieng',
            'principal_member_number' => 'UAP-5000',
            'employer_name' => 'Stanbic Uganda',
            'valid_from' => '2027-01-01',
            'valid_to' => '2027-12-31',
            'copay_percent_override' => 15,
        ])->assertCreated()
            ->assertJsonPath('data.verification_status', 'unverified')
            ->assertJsonPath('data.eligibility.eligible', false)
            ->assertJsonPath('data.eligibility.reason', 'unverified')
            ->json('data');

        // Second active policy for same provider -> 409 pointing to existing policy
        $this->postJson("/api/v1/patients/{$this->patient->id}/insurances", [
            'insurance_provider_id' => $this->uap->id,
            'member_number' => 'UAP-5002',
        ])->assertStatus(409)
            ->assertJsonPath('existing_policy_id', $policy['id']);

        // Verify requires note >= 5 chars
        $this->postJson("/api/v1/patients/{$this->patient->id}/insurances/{$policy['id']}/verify", [
            'note' => 'ok',
        ])->assertStatus(422);

        // Verify succeeds and writes audit entry
        $this->postJson("/api/v1/patients/{$this->patient->id}/insurances/{$policy['id']}/verify", [
            'note' => 'Confirmed active dental benefit on UAP portal',
        ])->assertOk()
            ->assertJsonPath('data.verification_status', 'verified')
            ->assertJsonPath('data.eligibility.eligible', true);

        $this->assertDatabaseHas('audit_logs', [
            'action' => 'insurance_verified',
            'auditable_id' => $policy['id'],
        ]);

        // Non-sensitive edit keeps verified status
        $this->putJson("/api/v1/patients/{$this->patient->id}/insurances/{$policy['id']}", [
            'coverage_notes' => 'Updated notes only',
            'scheme_name' => 'Corporate Gold',
        ])->assertOk()
            ->assertJsonPath('data.verification_status', 'verified');

        // Sensitive edit (member_number) resets verification to unverified and audits it
        $this->putJson("/api/v1/patients/{$this->patient->id}/insurances/{$policy['id']}", [
            'member_number' => 'UAP-5001-REV',
        ])->assertOk()
            ->assertJsonPath('data.verification_status', 'unverified')
            ->assertJsonPath('data.eligibility.reason', 'unverified');

        $this->assertDatabaseHas('audit_logs', [
            'action' => 'insurance_verification_reset',
            'auditable_id' => $policy['id'],
        ]);

        // Re-verify then edit valid_to -> resets again
        $this->postJson("/api/v1/patients/{$this->patient->id}/insurances/{$policy['id']}/verify", [
            'note' => 'Re-verified updated card number',
        ])->assertOk();
        $this->putJson("/api/v1/patients/{$this->patient->id}/insurances/{$policy['id']}", [
            'valid_to' => '2028-06-30',
        ])->assertOk()
            ->assertJsonPath('data.verification_status', 'unverified');

        // Reject verification requires note
        $this->postJson("/api/v1/patients/{$this->patient->id}/insurances/{$policy['id']}/reject-verification", [
            'note' => 'Card suspended by employer',
        ])->assertOk()
            ->assertJsonPath('data.verification_status', 'rejected')
            ->assertJsonPath('data.eligibility.reason', 'rejected');

        // Legacy blank member_number cannot be verified until filled, but can be deactivated
        $legacyBlank = PatientInsurance::create([
            'patient_id' => $this->patient->id,
            'insurance_provider_id' => $this->jubilee->id,
            'member_number' => '',
            'is_active' => true,
        ]);
        $this->postJson("/api/v1/patients/{$this->patient->id}/insurances/{$legacyBlank->id}/verify", [
            'note' => 'Trying to verify blank member number',
        ])->assertStatus(422);

        $this->putJson("/api/v1/patients/{$this->patient->id}/insurances/{$legacyBlank->id}", [
            'is_active' => false,
            'reason' => 'Old unverified entry',
        ])->assertOk()->assertJsonPath('data.is_active', false);
    }

    public function test_consultation_clearance_requires_eligibility_revert_works_and_exceptions_exclude_void_and_reverted(): void
    {
        $this->freeze('2027-02-10T09:00:00+03:00');
        $visit = $this->checkInVisit('2027-02-10T10:00:00+03:00');

        $policy = PatientInsurance::create([
            'patient_id' => $this->patient->id,
            'insurance_provider_id' => $this->uap->id,
            'member_number' => 'UAP-CL-1',
            'verification_status' => 'unverified',
            'is_active' => true,
        ]);

        // Unverified policy blocked with 422
        Sanctum::actingAs($this->reception);
        $this->postJson("/api/v1/visits/{$visit->id}/consultation/insurance-clear", [
            'patient_insurance_id' => $policy->id,
            'card_seen' => true,
        ])->assertStatus(422);

        // Verify policy -> clearance succeeds and links provider + policy IDs on invoice
        $this->postJson("/api/v1/patients/{$this->patient->id}/insurances/{$policy->id}/verify", [
            'note' => 'Verified card at front desk',
        ])->assertOk();

        $this->postJson("/api/v1/visits/{$visit->id}/consultation/insurance-clear", [
            'patient_insurance_id' => $policy->id,
            'card_seen' => true,
        ])->assertOk()
            ->assertJsonPath('data.status', Visit::STATUS_WAITING_FOR_DOCTOR)
            ->assertJsonPath('data.consultation_cleared_via', Visit::CLEARED_INSURANCE);

        $inv = Invoice::findOrFail($visit->consultation_invoice_id);
        $this->assertSame($this->uap->id, $inv->insurance_provider_id);
        $this->assertSame($policy->id, $inv->patient_insurance_id);
        $this->assertSame('paid', $inv->status);

        // Revert clearance while still waiting_for_doctor -> resets invoice & visit
        $this->postJson("/api/v1/visits/{$visit->id}/consultation/revert-clearance", [
            'reason' => 'Selected wrong insurer by mistake',
        ])->assertOk()
            ->assertJsonPath('data.status', Visit::STATUS_AWAITING_CONSULTATION_FEE)
            ->assertJsonPath('data.consultation_cleared_via', null)
            ->assertJsonPath('data.consultation_invoice_status', 'issued')
            ->assertJsonPath('data.consultation_balance', 50000);

        $inv->refresh();
        $this->assertSame(0, $inv->insurance_amount);
        $this->assertNull($inv->insurance_provider_id);
        $this->assertNull($inv->patient_insurance_id);
        $this->assertSame(50000, $inv->total);
        $this->assertSame('issued', $inv->status);
        $this->assertDatabaseHas('audit_logs', [
            'action' => 'consultation_clearance_reverted',
            'auditable_id' => $visit->id,
        ]);

        // Reverted clearance must NOT appear in consultation exceptions
        Sanctum::actingAs($this->accountant);
        $repAfterRevert = $this->getJson('/api/v1/reports/consultation-exceptions?from=2027-02-01&to=2027-02-28')
            ->assertOk()
            ->json('data');
        $this->assertSame(0, $repAfterRevert['totals']['insurance_count']);

        // Clear again, then patient leaves without being seen -> invoice voided -> excluded from exceptions report
        Sanctum::actingAs($this->reception);
        $this->postJson("/api/v1/visits/{$visit->id}/consultation/insurance-clear", [
            'patient_insurance_id' => $policy->id,
            'card_seen' => true,
        ])->assertOk();
        $this->postJson("/api/v1/visits/{$visit->id}/leave", [
            'reason' => 'Patient could not wait',
        ])->assertOk();

        Sanctum::actingAs($this->accountant);
        $repAfterLeave = $this->getJson('/api/v1/reports/consultation-exceptions?from=2027-02-01&to=2027-02-28')
            ->assertOk()
            ->json('data');
        $this->assertSame(0, $repAfterLeave['totals']['insurance_count']);

        // Clear a new visit and start it with doctor -> revert-clearance must be blocked (409)
        $visit2 = $this->checkInVisit('2027-02-10T11:00:00+03:00');
        Sanctum::actingAs($this->reception);
        $this->postJson("/api/v1/visits/{$visit2->id}/consultation/insurance-clear", [
            'patient_insurance_id' => $policy->id,
            'card_seen' => true,
        ])->assertOk();
        Sanctum::actingAs($this->dentist);
        $this->postJson("/api/v1/visits/{$visit2->id}/start")->assertOk();

        Sanctum::actingAs($this->admin);
        $this->postJson("/api/v1/visits/{$visit2->id}/consultation/revert-clearance", [
            'reason' => 'Too late to revert',
        ])->assertStatus(409);

        // Live cleared visit DOES appear in exceptions report
        Sanctum::actingAs($this->accountant);
        $repLive = $this->getJson('/api/v1/reports/consultation-exceptions?from=2027-02-01&to=2027-02-28')
            ->assertOk()
            ->json('data');
        $this->assertSame(1, $repLive['totals']['insurance_count']);
        $this->assertSame(50000, $repLive['totals']['insurance_total']);
    }

    public function test_website_booking_keeps_reported_insurer_hint_without_creating_blank_policy(): void
    {
        $this->freeze('2027-02-09T10:00:00+03:00');
        config(['website.turnstile_secret' => 'local-test-key']);
        Http::fake(['challenges.cloudflare.com/*' => Http::response(['success' => true])]);

        $ref = $this->postJson('/api/v1/public/booking-requests', [
            'full_name' => 'Sarah Achieng',
            'phone' => '0772800001',
            'service_id' => $this->fillingService->id,
            'preferred_dentist_id' => $this->dentist->id,
            'preferred_starts_at' => '2027-02-10T09:00:00+03:00',
            'is_returning_patient' => 'yes',
            'insurance_provider_id' => $this->uap->id,
            'consent_given' => true,
            'consent_text_version' => 1,
            'form_loaded_at' => now()->subSeconds(10)->toISOString(),
            'turnstile_token' => 'test-token',
            'website' => '',
        ])->assertCreated()->json('reference');

        $booking = BookingRequest::where('reference', $ref)->firstOrFail();

        Sanctum::actingAs($this->reception);
        $this->postJson("/api/v1/booking-requests/{$booking->id}/confirm", [
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentist->id,
            'starts_at' => '2027-02-10T09:00:00+03:00',
        ])->assertOk()
            ->assertJsonPath('data.insurance_provider_id', $this->uap->id)
            ->assertJsonPath('data.insurance_provider_name', $this->uap->name);

        // No blank patient_insurances row created
        $this->assertDatabaseCount('patient_insurances', 0);

        // Patient detail surfaces reported_online_insurance hint until policy is added
        $this->getJson("/api/v1/patients/{$this->patient->id}")
            ->assertOk()
            ->assertJsonPath('data.reported_online_insurance.provider_id', $this->uap->id)
            ->assertJsonPath('data.reported_online_insurance.provider_name', $this->uap->name);

        // Once policy is added, the hint clears
        $this->postJson("/api/v1/patients/{$this->patient->id}/insurances", [
            'insurance_provider_id' => $this->uap->id,
            'member_number' => 'UAP-9090',
        ])->assertCreated();

        $this->getJson("/api/v1/patients/{$this->patient->id}")
            ->assertOk()
            ->assertJsonPath('data.reported_online_insurance', null);
    }

    public function test_inactive_providers_excluded_from_summary_filter_mix_and_cache_revalidation_triggers(): void
    {
        $this->freeze('2027-02-10T10:00:00+03:00');
        config([
            'website.revalidation_url' => 'https://site.example/api/revalidate',
            'website.revalidation_secret' => 'secret-token',
        ]);

        // Link patient to UAP and warm caches
        Sanctum::actingAs($this->reception);
        $this->postJson("/api/v1/patients/{$this->patient->id}/insurances", [
            'insurance_provider_id' => $this->uap->id,
            'member_number' => 'UAP-111',
        ])->assertCreated();

        Sanctum::actingAs($this->admin);
        $this->getJson('/api/v1/patients/summary')->assertOk()
            ->assertJsonPath('data.tiles.insured_count', 1)
            ->assertJsonPath('data.tiles.self_pay_count', 0);
        $this->getJson('/api/v1/dashboard/analytics')->assertOk()
            ->assertJsonPath('data.insurance_mix.insured_count', 1);
        $this->getJson('/api/v1/patients?insurance=insured')->assertOk()
            ->assertJsonPath('meta.total', 1);

        // Editing internal-only field must NOT trigger website revalidation
        Http::fake(['site.example/*' => Http::response(['revalidated' => true], 200)]);
        $this->putJson("/api/v1/insurance-providers/{$this->uap->id}", [
            'default_copay_percent' => 20,
            'claim_notes' => 'Internal note only',
        ])->assertOk();
        Http::assertNothingSent();

        // Deactivating provider (public field) MUST trigger website revalidation AND immediately clear caches
        $this->putJson("/api/v1/insurance-providers/{$this->uap->id}", [
            'is_active' => false,
        ])->assertOk();
        Http::assertSent(fn ($req) => $req->url() === 'https://site.example/api/revalidate');

        // Patient now counts as self-pay immediately (caches cleared, inactive provider excluded)
        $this->getJson('/api/v1/patients/summary')->assertOk()
            ->assertJsonPath('data.tiles.insured_count', 0)
            ->assertJsonPath('data.tiles.self_pay_count', 1);
        $this->getJson('/api/v1/dashboard/analytics')->assertOk()
            ->assertJsonPath('data.insurance_mix.insured_count', 0);
        $this->getJson('/api/v1/patients?insurance=insured')->assertOk()
            ->assertJsonPath('meta.total', 0);
        $this->getJson('/api/v1/patients?insurance=self_pay')->assertOk()
            ->assertJsonPath('meta.total', 1);
        $this->getJson("/api/v1/patients/{$this->patient->id}")->assertOk()
            ->assertJsonPath('data.insurance_summary', null);
    }

    public function test_manual_invoice_insurer_validation_and_fk_storage(): void
    {
        $this->freeze('2027-02-10T10:00:00+03:00');
        Sanctum::actingAs($this->reception);

        // insurance_amount > 0 without provider/name -> 422
        $this->postJson('/api/v1/invoices', [
            'patient_id' => $this->patient->id,
            'insurance_amount' => 50000,
            'items' => [
                ['service_id' => $this->fillingService->id, 'description' => 'Filling', 'quantity' => 1, 'unit_price' => 150000],
            ],
        ])->assertStatus(422);

        $policy = PatientInsurance::create([
            'patient_id' => $this->patient->id,
            'insurance_provider_id' => $this->uap->id,
            'member_number' => 'UAP-INV-1',
            'is_active' => true,
        ]);

        // With patient_insurance_id -> stores both IDs + provider snapshot
        $res = $this->postJson('/api/v1/invoices', [
            'patient_id' => $this->patient->id,
            'insurance_amount' => 100000,
            'patient_insurance_id' => $policy->id,
            'items' => [
                ['service_id' => $this->fillingService->id, 'description' => 'Filling', 'quantity' => 1, 'unit_price' => 150000],
            ],
        ])->assertCreated();

        $res->assertJsonPath('data.insurance_provider_id', $this->uap->id)
            ->assertJsonPath('data.patient_insurance_id', $policy->id)
            ->assertJsonPath('data.insurance_provider_name', $this->uap->name)
            ->assertJsonPath('data.total', 50000);
    }

    public function test_rule_resolver_precedence_and_service_rules_crud_and_roles(): void
    {
        $this->freeze('2027-02-10T10:00:00+03:00');

        // Accountant can create/edit providers and rules (payment_terms_days may stay empty/null)
        Sanctum::actingAs($this->accountant);
        $provRes = $this->postJson('/api/v1/insurance-providers', [
            'name' => 'Sanlam Dental',
            'contact' => '+256312000777',
            'default_copay_percent' => 10,
            'covers_medicines' => false,
            'claim_submission_method' => 'email',
            'claim_email' => 'claims@sanlam.ug',
            'portal_url' => 'https://portal.sanlam.ug',
            'payment_terms_days' => null,
        ])->assertCreated();
        $provData = $provRes->json('data');
        $provId = $provData['id'];
        $this->assertArrayNotHasKey('requires_signed_form', $provData);
        $this->assertNull($provData['payment_terms_days']);

        // Confirm amended schema dropped requires_preauth and requires_signed_form
        $this->assertFalse(Schema::hasColumn('insurer_service_rules', 'requires_preauth'));
        $this->assertFalse(Schema::hasColumn('insurance_providers', 'requires_signed_form'));

        // Validation: percent > 100, invalid email/url, payment_terms_days > 365
        $this->putJson("/api/v1/insurance-providers/{$provId}", [
            'default_copay_percent' => 105,
        ])->assertStatus(422);
        $this->putJson("/api/v1/insurance-providers/{$provId}", [
            'payment_terms_days' => 400,
        ])->assertStatus(422);

        // Rule validation: neither service nor category -> 422; both -> 422
        $this->postJson("/api/v1/insurance-providers/{$provId}/service-rules", [
            'coverage' => 'excluded',
        ])->assertStatus(422);
        $this->postJson("/api/v1/insurance-providers/{$provId}/service-rules", [
            'service_id' => $this->crownService->id,
            'category' => 'Prosthodontics',
            'coverage' => 'excluded',
        ])->assertStatus(422);

        // Category rule (Prosthodontics -> excluded)
        $catRule = $this->postJson("/api/v1/insurance-providers/{$provId}/service-rules", [
            'category' => 'Prosthodontics',
            'coverage' => 'excluded',
        ])->assertCreated()->json('data');
        $this->assertArrayNotHasKey('requires_preauth', $catRule);

        // Duplicate category rule -> 409
        $this->postJson("/api/v1/insurance-providers/{$provId}/service-rules", [
            'category' => 'Prosthodontics',
            'coverage' => 'covered',
        ])->assertStatus(409);

        $resolver = app(RuleResolver::class);

        // 1. Default (Filling in Restorative has no rule)
        $defaultRes = $resolver->resolve($provId, $this->fillingService);
        $this->assertSame('covered', $defaultRes['coverage']);
        $this->assertArrayNotHasKey('requires_preauth', $defaultRes);
        $this->assertSame('default', $defaultRes['source']);

        // 2. Category rule applies to Crown (Prosthodontics)
        $catResolved = $resolver->resolve($provId, $this->crownService);
        $this->assertSame('excluded', $catResolved['coverage']);
        $this->assertArrayNotHasKey('requires_preauth', $catResolved);
        $this->assertSame('category', $catResolved['source']);

        // 3. Specific service rule overrides category rule
        $svcRule = $this->postJson("/api/v1/insurance-providers/{$provId}/service-rules", [
            'service_id' => $this->crownService->id,
            'coverage' => 'covered',
            'notes' => 'Crown covered under executive plan',
        ])->assertCreated()->json('data');
        $this->assertArrayNotHasKey('requires_preauth', $svcRule);

        $svcResolved = $this->getJson("/api/v1/insurance-providers/{$provId}/service-rules/resolve?service_id={$this->crownService->id}")
            ->assertOk()
            ->json('data');
        $this->assertSame('covered', $svcResolved['coverage']);
        $this->assertArrayNotHasKey('requires_preauth', $svcResolved);
        $this->assertSame('service', $svcResolved['source']);

        // Delete specific service rule -> falls back to category rule
        $this->deleteJson("/api/v1/insurance-providers/{$provId}/service-rules/{$svcRule['id']}")
            ->assertNoContent();
        $this->assertSame('category', $resolver->resolve($provId, $this->crownService)['source']);

        // Receptionist: read-only on providers & rules, 403 on write
        Sanctum::actingAs($this->reception);
        $this->getJson("/api/v1/insurance-providers/{$provId}/service-rules")->assertOk();
        $this->getJson("/api/v1/insurance-providers/{$provId}/service-rules/resolve?service_id={$this->crownService->id}")->assertOk();
        $this->postJson("/api/v1/insurance-providers/{$provId}/service-rules", [
            'category' => 'Surgery',
            'coverage' => 'excluded',
        ])->assertForbidden();
        $this->putJson("/api/v1/insurance-providers/{$provId}/service-rules/{$catRule['id']}", [
            'coverage' => 'covered',
        ])->assertForbidden();
        $this->deleteJson("/api/v1/insurance-providers/{$provId}/service-rules/{$catRule['id']}")->assertForbidden();

        // Dentist: 403 on all insurance endpoints, but sees read-only insurance_summary (no member_number) on visit/queue/patient
        $pi = PatientInsurance::create([
            'patient_id' => $this->patient->id,
            'insurance_provider_id' => $this->uap->id,
            'member_number' => 'SECRET-MEM-99',
            'verification_status' => 'verified',
            'verified_by' => $this->reception->id,
            'verified_at' => now(),
            'verification_note' => 'Verified active policy',
            'is_active' => true,
        ]);
        $visit = $this->checkInVisit('2027-02-10T10:00:00+03:00');

        Sanctum::actingAs($this->dentist);
        $this->getJson('/api/v1/insurance-providers')->assertForbidden();
        $this->getJson("/api/v1/insurance-providers/{$provId}/service-rules")->assertForbidden();
        $this->getJson("/api/v1/patients/{$this->patient->id}/insurances")->assertForbidden();
        $this->postJson("/api/v1/patients/{$this->patient->id}/insurances/{$pi->id}/verify", ['note' => 'Dentist attempt'])->assertForbidden();
        $this->postJson("/api/v1/visits/{$visit->id}/consultation/revert-clearance", ['reason' => 'Dentist attempt'])->assertForbidden();

        $queueRes = $this->getJson('/api/v1/visits/queue?date=2027-02-10')->assertOk();
        $queueRes->assertJsonPath('data.0.insurance_summary.provider_name', $this->uap->name)
            ->assertJsonPath('data.0.insurance_summary.verified', true);
        $this->assertStringNotContainsString('SECRET-MEM-99', $queueRes->getContent());

        $patientRes = $this->getJson("/api/v1/patients/{$this->patient->id}")->assertOk();
        $patientRes->assertJsonPath('data.insurance_summary.provider_name', $this->uap->name)
            ->assertJsonPath('data.insurance_summary.verified', true);
        $this->assertStringNotContainsString('SECRET-MEM-99', $patientRes->getContent());
    }

    public function test_migration_backfill_matches_exact_unique_provider_name_and_leaves_unmatched_null(): void
    {
        $matchedInv = Invoice::create([
            'invoice_number' => 'INV-BF-001',
            'patient_id' => $this->patient->id,
            'invoice_type' => Invoice::TYPE_GENERAL,
            'issued_at' => now(),
            'due_date' => now()->addDays(14)->toDateString(),
            'subtotal' => 100000,
            'discount_amount' => 0,
            'insurance_amount' => 50000,
            'insurance_provider_name' => '  uap old mutual uganda  ',
            'insurance_provider_id' => null,
            'total' => 50000,
            'amount_paid' => 0,
            'balance' => 50000,
            'status' => Invoice::STATUS_ISSUED,
            'created_by' => $this->admin->id,
        ]);

        $unmatchedInv = Invoice::create([
            'invoice_number' => 'INV-BF-002',
            'patient_id' => $this->patient->id,
            'invoice_type' => Invoice::TYPE_GENERAL,
            'issued_at' => now(),
            'due_date' => now()->addDays(14)->toDateString(),
            'subtotal' => 100000,
            'discount_amount' => 0,
            'insurance_amount' => 50000,
            'insurance_provider_name' => 'Unknown Legacy Co',
            'insurance_provider_id' => null,
            'total' => 50000,
            'amount_paid' => 0,
            'balance' => 50000,
            'status' => Invoice::STATUS_ISSUED,
            'created_by' => $this->admin->id,
        ]);

        // Re-run the idempotent migration up() to verify backfill logic
        $migration = require database_path('migrations/2026_12_25_000100_add_insurance_foundation_schema.php');
        $migration->up();

        $this->assertSame($this->uap->id, $matchedInv->fresh()->insurance_provider_id);
        $this->assertNull($unmatchedInv->fresh()->insurance_provider_id);
        $this->assertSame(1, DB::table('invoices')->whereNotNull('insurance_provider_id')->count());
    }

    public function test_patient_adult_age_setting_defaults_validation_and_role_guards(): void
    {
        // Default is 18
        Sanctum::actingAs($this->admin);
        $this->getJson('/api/v1/settings')
            ->assertOk()
            ->assertJsonPath('data.patient_adult_age', 18);

        // Boundaries 16 and 21 accepted
        $this->putJson('/api/v1/settings', ['patient_adult_age' => 16])
            ->assertOk()
            ->assertJsonPath('data.patient_adult_age', 16);

        $this->putJson('/api/v1/settings', ['patient_adult_age' => 21])
            ->assertOk()
            ->assertJsonPath('data.patient_adult_age', 21);

        // Out-of-range values rejected with 422
        $this->putJson('/api/v1/settings', ['patient_adult_age' => 15])->assertStatus(422);
        $this->putJson('/api/v1/settings', ['patient_adult_age' => 22])->assertStatus(422);

        // Non-Admin roles receive 403
        foreach ([$this->reception, $this->accountant, $this->dentist] as $nonAdmin) {
            Sanctum::actingAs($nonAdmin);
            $this->putJson('/api/v1/settings', ['patient_adult_age' => 18])->assertForbidden();
        }
    }
}
