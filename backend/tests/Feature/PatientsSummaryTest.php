<?php

namespace Tests\Feature;

use App\Enums\Role;
use App\Models\Appointment;
use App\Models\BookingRequest;
use App\Models\InsuranceProvider;
use App\Models\Invoice;
use App\Models\Patient;
use App\Models\PatientInsurance;
use App\Models\Service;
use App\Models\Setting;
use App\Models\User;
use App\Models\Visit;
use App\Services\PatientSummaryService;
use Carbon\CarbonImmutable;
use Database\Seeders\DatabaseSeeder;
use Database\Seeders\WebsiteContentSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class PatientsSummaryTest extends TestCase
{
    use RefreshDatabase;

    private User $admin;
    private User $receptionist;
    private User $dentist;
    private User $accountant;

    protected function setUp(): void
    {
        parent::setUp();

        // Anchor to 2026-12-16 12:00 Kampala (UTC+03:00)
        $this->travelTo(CarbonImmutable::parse('2026-12-16T12:00:00+03:00'));
        PatientSummaryService::clearCache();

        $this->admin = User::factory()->create(['role' => Role::Admin, 'is_active' => true]);
        $this->receptionist = User::factory()->create(['role' => Role::Receptionist, 'is_active' => true]);
        $this->dentist = User::factory()->create(['role' => Role::Dentist, 'is_active' => true]);
        $this->accountant = User::factory()->create(['role' => Role::Accountant, 'is_active' => true]);
    }

    private function makePatient(array $attrs = []): Patient
    {
        static $seq = 1000;
        $seq++;

        return Patient::create($attrs + [
            'patient_number' => sprintf('TD-%06d', $seq),
            'first_name' => 'Test',
            'last_name' => "Patient{$seq}",
            'date_of_birth' => '1992-04-15',
            'gender' => 'female',
            'phone' => '+256772'.sprintf('%06d', $seq),
            'registered_by' => $this->admin->id,
            'registration_source' => 'walk_in',
        ]);
    }

    public function test_summary_counts_seeded_data_and_tile_clicks_equal_list_totals(): void
    {
        $this->seed(DatabaseSeeder::class);
        PatientSummaryService::clearCache();

        Sanctum::actingAs($this->admin);
        $summary = $this->getJson('/api/v1/patients/summary')->assertOk()->json('data');
        $tiles = $summary['tiles'];

        $this->assertGreaterThan(0, $tiles['total_patients']);

        // Every tile click must return meta.total equal to the tile count
        $this->assertSame(
            $tiles['registered_this_month'],
            $this->getJson('/api/v1/patients?registered=this_month')->assertOk()->json('meta.total')
        );
        $this->assertSame(
            $tiles['with_outstanding_balance'],
            $this->getJson('/api/v1/patients?balance=gt0')->assertOk()->json('meta.total')
        );
        $this->assertSame(
            $tiles['due_for_recall'],
            $this->getJson('/api/v1/patients?recall=due')->assertOk()->json('meta.total')
        );
        $this->assertSame(
            $tiles['no_upcoming_appointment'],
            $this->getJson('/api/v1/patients?upcoming=none')->assertOk()->json('meta.total')
        );
        $this->assertSame(
            $tiles['insured_count'],
            $this->getJson('/api/v1/patients?insurance=insured')->assertOk()->json('meta.total')
        );
        $this->assertSame(
            $tiles['self_pay_count'],
            $this->getJson('/api/v1/patients?insurance=self_pay')->assertOk()->json('meta.total')
        );
    }

    public function test_recall_boundary_never_visited_upcoming_statuses_and_balances(): void
    {
        Setting::updateOrCreate(['key' => 'recall_months'], ['value' => '6']);

        // P1: never visited, has voided invoice (should NOT count for recall or balance), has cancelled future appt (counts as no upcoming)
        $p1 = $this->makePatient(['date_of_birth' => '2018-01-01', 'gender' => 'male', 'registration_source' => 'website']);
        Invoice::create([
            'invoice_number' => 'INV-009001',
            'patient_id' => $p1->id,
            'issued_at' => '2026-12-10',
            'due_date' => '2026-12-24',
            'subtotal' => 100000,
            'discount_amount' => 0,
            'insurance_amount' => 0,
            'total' => 100000,
            'amount_paid' => 0,
            'balance' => 100000,
            'status' => 'void',
            'created_by' => $this->admin->id,
        ]);
        Appointment::create([
            'patient_id' => $p1->id,
            'dentist_id' => $this->dentist->id,
            'starts_at' => '2026-12-20 09:00:00',
            'ends_at' => '2026-12-20 09:30:00',
            'status' => 'cancelled',
            'reason' => 'Cancelled check',
            'created_by' => $this->admin->id,
        ]);

        // P2: last visit EXACTLY 6 months ago (2026-06-16 12:00+03:00 = 09:00Z) -> NOT overdue yet; has no_show future appt -> counts as no upcoming; partially paid invoice (balance 45,000)
        $p2 = $this->makePatient(['date_of_birth' => '2011-05-01', 'gender' => 'female', 'registration_source' => 'walk_in']);
        Visit::create([
            'patient_id' => $p2->id,
            'dentist_id' => $this->dentist->id,
            'visited_at' => CarbonImmutable::parse('2026-06-16T12:00:00+03:00')->setTimezone(config('app.timezone')),
            'chief_complaint' => 'Checkup',
            'diagnosis' => 'Healthy',
            'treatment_notes' => 'Scaling',
        ]);
        Appointment::create([
            'patient_id' => $p2->id,
            'dentist_id' => $this->dentist->id,
            'starts_at' => '2026-12-21 10:00:00',
            'ends_at' => '2026-12-21 10:30:00',
            'status' => 'no_show',
            'reason' => 'No-show check',
            'created_by' => $this->admin->id,
        ]);
        Invoice::create([
            'invoice_number' => 'INV-009002',
            'patient_id' => $p2->id,
            'issued_at' => '2026-12-10',
            'due_date' => '2026-12-24',
            'subtotal' => 100000,
            'discount_amount' => 0,
            'insurance_amount' => 0,
            'total' => 100000,
            'amount_paid' => 55000,
            'balance' => 45000,
            'status' => 'partially_paid',
            'created_by' => $this->admin->id,
        ]);

        // P3: last visit 6 months + 1 day ago (2026-06-15) -> DUE FOR RECALL; has confirmed future appt -> NOT in no_upcoming; insured
        $p3 = $this->makePatient(['date_of_birth' => '1955-02-01', 'gender' => 'other', 'registration_source' => 'other']);
        Visit::create([
            'patient_id' => $p3->id,
            'dentist_id' => $this->dentist->id,
            'visited_at' => CarbonImmutable::parse('2026-06-15T10:00:00+03:00')->setTimezone(config('app.timezone')),
            'chief_complaint' => 'Pain',
            'diagnosis' => 'Caries',
            'treatment_notes' => 'Filling',
        ]);
        Appointment::create([
            'patient_id' => $p3->id,
            'dentist_id' => $this->dentist->id,
            'starts_at' => '2026-12-22 10:00:00',
            'ends_at' => '2026-12-22 10:30:00',
            'status' => 'confirmed',
            'reason' => 'Follow up',
            'created_by' => $this->admin->id,
        ]);
        $provider = InsuranceProvider::create(['name' => 'Jubilee Health', 'contact' => '+256772555111', 'is_active' => true]);
        PatientInsurance::create([
            'patient_id' => $p3->id,
            'insurance_provider_id' => $provider->id,
            'member_number' => 'JUB-123',
            'is_active' => true,
        ]);

        PatientSummaryService::clearCache();
        Sanctum::actingAs($this->admin);
        $data = $this->getJson('/api/v1/patients/summary')->assertOk()->json('data');

        $this->assertSame(3, $data['tiles']['total_patients']);
        $this->assertSame(1, $data['tiles']['with_outstanding_balance']);
        $this->assertSame(45000, $data['tiles']['outstanding_balance_total']);
        $this->assertSame(1, $data['tiles']['due_for_recall']);
        $this->assertSame(2, $data['tiles']['no_upcoming_appointment']);
        $this->assertSame(1, $data['tiles']['insured_count']);
        $this->assertSame(2, $data['tiles']['self_pay_count']);

        // Tile click parity
        $this->assertSame(1, $this->getJson('/api/v1/patients?balance=gt0')->assertOk()->json('meta.total'));
        $this->assertSame(1, $this->getJson('/api/v1/patients?recall=due')->assertOk()->json('meta.total'));
        $this->assertSame(2, $this->getJson('/api/v1/patients?upcoming=none')->assertOk()->json('meta.total'));
        $this->assertSame(1, $this->getJson('/api/v1/patients?insurance=insured')->assertOk()->json('meta.total'));
        $this->assertSame(2, $this->getJson('/api/v1/patients?insurance=self_pay')->assertOk()->json('meta.total'));
    }

    public function test_role_restrictions_on_summary_endpoint(): void
    {
        $this->makePatient();
        PatientSummaryService::clearCache();

        // Admin & Receptionist get all tiles & breakdown
        foreach ([$this->admin, $this->receptionist] as $actor) {
            Sanctum::actingAs($actor);
            $res = $this->getJson('/api/v1/patients/summary')->assertOk()->json('data');
            $this->assertArrayHasKey('with_outstanding_balance', $res['tiles']);
            $this->assertArrayHasKey('due_for_recall', $res['tiles']);
            $this->assertArrayHasKey('no_upcoming_appointment', $res['tiles']);
            $this->assertArrayHasKey('insured_count', $res['tiles']);
            $this->assertArrayHasKey('age_groups', $res['breakdown']);
            $this->assertArrayHasKey('insurance', $res['breakdown']);
        }

        // Dentist: NO balances and NO insurance anywhere
        Sanctum::actingAs($this->dentist);
        $dentistRes = $this->getJson('/api/v1/patients/summary')->assertOk()->json('data');
        $this->assertArrayHasKey('total_patients', $dentistRes['tiles']);
        $this->assertArrayHasKey('due_for_recall', $dentistRes['tiles']);
        $this->assertArrayHasKey('no_upcoming_appointment', $dentistRes['tiles']);
        $this->assertArrayNotHasKey('with_outstanding_balance', $dentistRes['tiles']);
        $this->assertArrayNotHasKey('outstanding_balance_total', $dentistRes['tiles']);
        $this->assertArrayNotHasKey('insured_count', $dentistRes['tiles']);
        $this->assertArrayNotHasKey('self_pay_count', $dentistRes['tiles']);
        $this->assertArrayHasKey('age_groups', $dentistRes['breakdown']);
        $this->assertArrayNotHasKey('insurance', $dentistRes['breakdown']);

        // Accountant: ONLY total, balances, insurance (NO recall, upcoming, age, gender, source)
        Sanctum::actingAs($this->accountant);
        $acctRes = $this->getJson('/api/v1/patients/summary')->assertOk()->json('data');
        $this->assertArrayHasKey('total_patients', $acctRes['tiles']);
        $this->assertArrayHasKey('with_outstanding_balance', $acctRes['tiles']);
        $this->assertArrayHasKey('insured_count', $acctRes['tiles']);
        $this->assertArrayNotHasKey('due_for_recall', $acctRes['tiles']);
        $this->assertArrayNotHasKey('no_upcoming_appointment', $acctRes['tiles']);
        $this->assertArrayHasKey('insurance', $acctRes['breakdown']);
        $this->assertArrayNotHasKey('age_groups', $acctRes['breakdown']);
        $this->assertArrayNotHasKey('gender', $acctRes['breakdown']);
        $this->assertArrayNotHasKey('registration_source', $acctRes['breakdown']);
    }

    public function test_month_boundaries_in_africa_kampala_timezone(): void
    {
        $appTz = (string) config('app.timezone', 'UTC');

        // 2026-11-30 21:30 UTC == 2026-12-01 00:30 Africa/Kampala -> THIS month (Dec)
        $pDec = $this->makePatient();
        DB::table('patients')->where('id', $pDec->id)->update([
            'created_at' => CarbonImmutable::parse('2026-11-30T21:30:00Z')->setTimezone($appTz)->toDateTimeString(),
        ]);

        // 2026-11-30 20:30 UTC == 2026-11-30 23:30 Africa/Kampala -> LAST month (Nov)
        $pNov = $this->makePatient();
        DB::table('patients')->where('id', $pNov->id)->update([
            'created_at' => CarbonImmutable::parse('2026-11-30T20:30:00Z')->setTimezone($appTz)->toDateTimeString(),
        ]);

        PatientSummaryService::clearCache();
        Sanctum::actingAs($this->admin);
        $data = $this->getJson('/api/v1/patients/summary')->assertOk()->json('data');

        $this->assertSame(1, $data['tiles']['registered_this_month']);
        $this->assertSame(1, $data['tiles']['registered_last_month']);
        $this->assertSame(1, $this->getJson('/api/v1/patients?registered=this_month')->assertOk()->json('meta.total'));
    }

    public function test_phone_normalization_invalid_numbers_duplicates_and_data_quality_report(): void
    {
        Sanctum::actingAs($this->receptionist);

        // Local 07xx input normalized and stored as +256XXXXXXXXX
        $created = $this->postJson('/api/v1/patients', [
            'first_name' => 'Grace',
            'last_name' => 'Namukasa',
            'date_of_birth' => '1990-05-10',
            'gender' => 'female',
            'phone' => '0784 136 204',
            'registration_source' => 'walk_in',
        ])->assertCreated();
        $this->assertSame('+256784136204', $created->json('data.phone'));

        // 2567xx input normalized to +256XXXXXXXXX
        $created2 = $this->postJson('/api/v1/patients', [
            'first_name' => 'John',
            'last_name' => 'Kato',
            'date_of_birth' => '1988-01-01',
            'gender' => 'male',
            'phone' => '256772999888',
        ])->assertCreated();
        $this->assertSame('+256772999888', $created2->json('data.phone'));

        // Invalid phone rejected
        $this->postJson('/api/v1/patients', [
            'first_name' => 'Bad',
            'last_name' => 'Phone',
            'date_of_birth' => '1990-01-01',
            'gender' => 'male',
            'phone' => '+256 UYIOOOWOORRRR',
        ])->assertUnprocessable()->assertJsonValidationErrors(['phone']);

        // Duplicate check detects same phone + similar name (slight typo "Grase Namukasa")
        $dupRes = $this->postJson('/api/v1/patients/check-duplicate', [
            'first_name' => 'Grase',
            'last_name' => 'Namukasa',
            'phone' => '0784136204',
        ])->assertOk();
        $this->assertSame('Same phone number and similar name', $dupRes->json('matches.0.reason'));

        // Insert a legacy invalid phone directly in DB and verify Admin-only data quality endpoint lists it without modifying it
        $badPatient = $this->makePatient(['phone' => '+256772000001']);
        DB::table('patients')->where('id', $badPatient->id)->update(['phone' => '078-BAD-NUM']);

        // Non-admin gets 403
        $this->getJson('/api/v1/patients/data-quality')->assertForbidden();

        Sanctum::actingAs($this->admin);
        $dq = $this->getJson('/api/v1/patients/data-quality')->assertOk()->json('data');
        $this->assertContains($badPatient->id, array_column($dq['invalid_phones'], 'id'));
        // Still unmodified in DB
        $this->assertSame('078-BAD-NUM', $badPatient->fresh()->phone);
    }

    public function test_website_booking_confirmation_sets_registration_source_to_website(): void
    {
        $this->seed(WebsiteContentSeeder::class);
        $service = Service::create(['code' => 'CONS-W', 'name' => 'Consultation', 'category' => 'Consultation', 'default_price' => 30000]);
        $booking = BookingRequest::factory()->create([
            'service_id' => $service->id,
            'preferred_dentist_id' => $this->dentist->id,
            'preferred_starts_at' => '2026-12-18 10:00:00',
            'phone' => '+256772444555',
            'status' => 'new',
        ]);

        Sanctum::actingAs($this->receptionist);
        $this->postJson("/api/v1/booking-requests/{$booking->id}/confirm", [
            'dentist_id' => $this->dentist->id,
            'starts_at' => '2026-12-18T10:00:00+03:00',
            'new_patient' => [
                'first_name' => 'Web',
                'last_name' => 'Patient',
                'date_of_birth' => '1995-03-10',
                'gender' => 'female',
            ],
        ])->assertOk();

        $this->assertDatabaseHas('patients', [
            'phone' => '+256772444555',
            'registration_source' => 'website',
        ]);
    }
}
