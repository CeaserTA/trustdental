<?php

namespace Tests\Feature;

use App\Enums\Role;
use App\Models\Appointment;
use App\Models\Expense;
use App\Models\ExpenseCategory;
use App\Models\InsuranceProvider;
use App\Models\Invoice;
use App\Models\InvoiceItem;
use App\Models\Patient;
use App\Models\PatientInsurance;
use App\Models\Payment;
use App\Models\Service;
use App\Models\User;
use App\Services\DashboardAnalyticsService;
use App\Services\PatientSummaryService;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class DashboardAnalyticsTest extends TestCase
{
    use RefreshDatabase;

    private User $admin;
    private User $receptionist;
    private User $dentist;
    private User $accountant;
    private Patient $patientA;
    private Patient $patientB;
    private ExpenseCategory $category;

    protected function setUp(): void
    {
        parent::setUp();

        // Anchor to Wednesday 2027-01-20 12:00 Kampala (UTC+03:00)
        $this->travelTo(CarbonImmutable::parse('2027-01-20T12:00:00+03:00'));
        DashboardAnalyticsService::clearCache();
        PatientSummaryService::clearCache();

        $this->admin = User::factory()->create(['role' => Role::Admin, 'is_active' => true]);
        $this->receptionist = User::factory()->create(['role' => Role::Receptionist, 'is_active' => true]);
        $this->dentist = User::factory()->create(['role' => Role::Dentist, 'is_active' => true]);
        $this->accountant = User::factory()->create(['role' => Role::Accountant, 'is_active' => true]);

        $this->patientA = Patient::create([
            'patient_number' => 'TD-003001',
            'first_name' => 'Grace',
            'last_name' => 'Namukasa',
            'date_of_birth' => '1991-03-10',
            'gender' => 'female',
            'phone' => '+256772300001',
            'registered_by' => $this->admin->id,
        ]);

        $this->patientB = Patient::create([
            'patient_number' => 'TD-003002',
            'first_name' => 'Moses',
            'last_name' => 'Okello',
            'date_of_birth' => '1989-07-22',
            'gender' => 'male',
            'phone' => '+256772300002',
            'registered_by' => $this->admin->id,
        ]);

        $this->category = ExpenseCategory::create(['name' => 'Supplies']);
    }

    public function test_revenue_vs_expenses_kampala_boundaries_reversals_voids_and_negative_net(): void
    {
        $appTz = (string) config('app.timezone', 'UTC');

        $inv = Invoice::create([
            'invoice_number' => 'INV-003001',
            'patient_id' => $this->patientA->id,
            'issued_at' => CarbonImmutable::parse('2026-12-31T20:00:00+03:00')->setTimezone($appTz),
            'due_date' => '2027-01-14',
            'subtotal' => 500000,
            'discount_amount' => 0,
            'insurance_amount' => 0,
            'total' => 500000,
            'amount_paid' => 500000,
            'balance' => 0,
            'status' => 'paid',
            'created_by' => $this->admin->id,
        ]);

        // Payment at 2026-12-31 23:30 Kampala (20:30 UTC) -> MUST count in December 2026
        Payment::create([
            'receipt_number' => 'RCP-003001',
            'invoice_id' => $inv->id,
            'patient_id' => $this->patientA->id,
            'amount' => 150000,
            'method' => 'cash',
            'paid_at' => CarbonImmutable::parse('2026-12-31T23:30:00+03:00')->setTimezone($appTz),
            'received_by' => $this->admin->id,
        ]);

        // Insurance payment in Jan 2027 -> MUST count in January 2027
        Payment::create([
            'receipt_number' => 'RCP-003002',
            'invoice_id' => $inv->id,
            'patient_id' => $this->patientA->id,
            'amount' => 200000,
            'method' => 'insurance',
            'paid_at' => CarbonImmutable::parse('2027-01-10T10:00:00+03:00')->setTimezone($appTz),
            'received_by' => $this->admin->id,
        ]);

        // Reversed payment + its reversal offset -> BOTH MUST be excluded
        $origReversed = Payment::create([
            'receipt_number' => 'RCP-003003',
            'invoice_id' => $inv->id,
            'patient_id' => $this->patientA->id,
            'amount' => 90000,
            'method' => 'cash',
            'paid_at' => CarbonImmutable::parse('2027-01-11T10:00:00+03:00')->setTimezone($appTz),
            'received_by' => $this->admin->id,
        ]);
        Payment::create([
            'receipt_number' => 'REV-003003',
            'invoice_id' => $inv->id,
            'patient_id' => $this->patientA->id,
            'amount' => -90000,
            'method' => 'cash',
            'paid_at' => CarbonImmutable::parse('2027-01-12T10:00:00+03:00')->setTimezone($appTz),
            'received_by' => $this->admin->id,
            'reversed_payment_id' => $origReversed->id,
        ]);

        // Payment on a void invoice -> MUST be excluded
        $voidInv = Invoice::create([
            'invoice_number' => 'INV-003002',
            'patient_id' => $this->patientA->id,
            'issued_at' => CarbonImmutable::parse('2027-01-05T10:00:00+03:00')->setTimezone($appTz),
            'due_date' => '2027-01-19',
            'subtotal' => 80000,
            'discount_amount' => 0,
            'insurance_amount' => 0,
            'total' => 80000,
            'amount_paid' => 80000,
            'balance' => 0,
            'status' => 'void',
            'created_by' => $this->admin->id,
        ]);
        Payment::create([
            'receipt_number' => 'RCP-003004',
            'invoice_id' => $voidInv->id,
            'patient_id' => $this->patientA->id,
            'amount' => 80000,
            'method' => 'cash',
            'paid_at' => CarbonImmutable::parse('2027-01-06T10:00:00+03:00')->setTimezone($appTz),
            'received_by' => $this->admin->id,
        ]);

        // Expenses: 350,000 in Jan 2027 (exceeds 200,000 revenue -> net -150,000), plus 1 soft-deleted expense ignored
        Expense::create([
            'expense_category_id' => $this->category->id,
            'description' => 'Gloves & consumables',
            'amount' => 350000,
            'expense_date' => '2027-01-08',
            'payment_method' => 'cash',
            'recorded_by' => $this->admin->id,
        ]);
        $deletedExpense = Expense::create([
            'expense_category_id' => $this->category->id,
            'description' => 'Deleted test expense',
            'amount' => 999000,
            'expense_date' => '2027-01-09',
            'payment_method' => 'cash',
            'recorded_by' => $this->admin->id,
        ]);
        $deletedExpense->delete();

        DashboardAnalyticsService::clearCache();
        Sanctum::actingAs($this->admin);

        $data = $this->getJson('/api/v1/dashboard/analytics?range=this_month')->assertOk()->json('data');
        $revExp = $data['revenue_expenses'];

        $this->assertCount(6, $revExp['series']);
        $byMonth = collect($revExp['series'])->keyBy('period_start');

        $this->assertSame(150000, $byMonth['2026-12-01']['revenue']);
        $this->assertSame(200000, $byMonth['2027-01-01']['revenue']);
        $this->assertSame(350000, $byMonth['2027-01-01']['expenses']);
        $this->assertSame(-150000, $revExp['current_month_net']);
        $this->assertSame(0, $byMonth['2026-10-01']['revenue']); // zero-filled
    }

    public function test_appointment_outcomes_monday_weeks_zero_denominator_and_excluded_statuses(): void
    {
        Sanctum::actingAs($this->admin);

        // Zero denominator -> no_show_rate is null
        $empty = $this->getJson('/api/v1/dashboard/analytics?range=this_month')->assertOk()->json('data');
        $this->assertNull($empty['appointment_outcomes']['no_show_rate']);
        $this->assertSame(0, $empty['appointment_outcomes']['totals']['total']);

        // Add outcomes in Jan 2027: 7 completed, 2 cancelled, 1 no_show (10% no-show rate)
        // Plus scheduled & confirmed (MUST be excluded)
        $statuses = [
            'completed', 'completed', 'completed', 'completed', 'completed', 'completed', 'completed',
            'cancelled', 'cancelled',
            'no_show',
            'scheduled', 'confirmed', 'checked_in', 'in_progress',
        ];
        foreach ($statuses as $idx => $status) {
            Appointment::create([
                'patient_id' => $this->patientA->id,
                'dentist_id' => $this->dentist->id,
                'starts_at' => sprintf('2027-01-%02d 09:00:00', 4 + $idx),
                'ends_at' => sprintf('2027-01-%02d 09:30:00', 4 + $idx),
                'status' => $status,
                'reason' => "Outcome {$status}",
                'created_by' => $this->admin->id,
            ]);
        }

        DashboardAnalyticsService::clearCache();
        $res = $this->getJson('/api/v1/dashboard/analytics?range=this_month')->assertOk()->json('data');
        $outcomes = $res['appointment_outcomes'];

        $this->assertSame('weekly', $outcomes['granularity']);
        $this->assertSame(7, $outcomes['totals']['completed']);
        $this->assertSame(2, $outcomes['totals']['cancelled']);
        $this->assertSame(1, $outcomes['totals']['no_show']);
        $this->assertSame(10, $outcomes['totals']['total']);
        $this->assertEquals(10.0, $outcomes['no_show_rate']);

        // Every weekly period starts on Monday
        foreach ($outcomes['series'] as $pt) {
            $d = CarbonImmutable::parse($pt['period_start'], 'Africa/Kampala');
            $this->assertSame(CarbonImmutable::MONDAY, $d->dayOfWeek);
        }
    }

    public function test_revenue_by_service_proportional_discounts_top_6_and_insurance_mix_parity(): void
    {
        $appTz = (string) config('app.timezone', 'UTC');

        // Create 7 services; 1 invoice with 20% discount across 2 items + separate invoices for tie-breaking & top-6 cap
        $services = [];
        foreach (['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon', 'Zeta', 'Eta'] as $i => $name) {
            $services[$name] = Service::create([
                'code' => "SRV-{$i}",
                'name' => $name,
                'category' => 'General',
                'default_price' => 100000,
            ]);
        }

        // Invoice 1: subtotal 300,000, discount 60,000 (20%): Alpha 200,000 -> 160,000; Beta 100,000 -> 80,000
        $inv1 = Invoice::create([
            'invoice_number' => 'INV-003101',
            'patient_id' => $this->patientA->id,
            'issued_at' => CarbonImmutable::parse('2027-01-10T10:00:00+03:00')->setTimezone($appTz),
            'due_date' => '2027-01-24',
            'subtotal' => 300000,
            'discount_amount' => 60000,
            'insurance_amount' => 0,
            'total' => 240000,
            'amount_paid' => 0,
            'balance' => 240000,
            'status' => 'issued',
            'created_by' => $this->admin->id,
        ]);
        InvoiceItem::create([
            'invoice_id' => $inv1->id,
            'service_id' => $services['Alpha']->id,
            'description' => 'Alpha',
            'quantity' => 1,
            'unit_price' => 200000,
            'line_total' => 200000,
        ]);
        InvoiceItem::create([
            'invoice_id' => $inv1->id,
            'service_id' => $services['Beta']->id,
            'description' => 'Beta',
            'quantity' => 1,
            'unit_price' => 100000,
            'line_total' => 100000,
        ]);

        // Invoice 2: Gamma=120k, Delta=100k, Epsilon=100k (tie with Delta -> Delta before Epsilon), Zeta=50k, Eta=10k (7th -> excluded from top 6)
        $inv2 = Invoice::create([
            'invoice_number' => 'INV-003102',
            'patient_id' => $this->patientB->id,
            'issued_at' => CarbonImmutable::parse('2027-01-12T10:00:00+03:00')->setTimezone($appTz),
            'due_date' => '2027-01-26',
            'subtotal' => 380000,
            'discount_amount' => 0,
            'insurance_amount' => 0,
            'total' => 380000,
            'amount_paid' => 0,
            'balance' => 380000,
            'status' => 'issued',
            'created_by' => $this->admin->id,
        ]);
        foreach ([['Gamma', 120000], ['Delta', 100000], ['Epsilon', 100000], ['Zeta', 50000], ['Eta', 10000]] as [$name, $amt]) {
            InvoiceItem::create([
                'invoice_id' => $inv2->id,
                'service_id' => $services[$name]->id,
                'description' => $name,
                'quantity' => 1,
                'unit_price' => $amt,
                'line_total' => $amt,
            ]);
        }

        // Draft invoice -> MUST be excluded
        $draftInv = Invoice::create([
            'invoice_number' => 'INV-003103',
            'patient_id' => $this->patientB->id,
            'issued_at' => CarbonImmutable::parse('2027-01-13T10:00:00+03:00')->setTimezone($appTz),
            'due_date' => '2027-01-27',
            'subtotal' => 999000,
            'discount_amount' => 0,
            'insurance_amount' => 0,
            'total' => 999000,
            'amount_paid' => 0,
            'balance' => 999000,
            'status' => 'draft',
            'created_by' => $this->admin->id,
        ]);
        InvoiceItem::create([
            'invoice_id' => $draftInv->id,
            'service_id' => $services['Eta']->id,
            'description' => 'Eta',
            'quantity' => 1,
            'unit_price' => 999000,
            'line_total' => 999000,
        ]);

        // Active insurance on patientA
        $insurer = InsuranceProvider::create(['name' => 'AAR Healthcare', 'contact' => '+256772555001', 'is_active' => true]);
        PatientInsurance::create([
            'patient_id' => $this->patientA->id,
            'insurance_provider_id' => $insurer->id,
            'member_number' => 'AAR-001',
            'is_active' => true,
        ]);

        DashboardAnalyticsService::clearCache();
        PatientSummaryService::clearCache();
        Sanctum::actingAs($this->admin);

        $analytics = $this->getJson('/api/v1/dashboard/analytics?range=this_month')->assertOk()->json('data');
        $summary = $this->getJson('/api/v1/patients/summary')->assertOk()->json('data');

        // Top 6 ordering & proportional discount verification
        $topServices = $analytics['revenue_by_service']['items'];
        $this->assertCount(6, $topServices);
        $this->assertSame([
            ['service' => 'Alpha', 'amount' => 160000],
            ['service' => 'Gamma', 'amount' => 120000],
            ['service' => 'Delta', 'amount' => 100000],
            ['service' => 'Epsilon', 'amount' => 100000],
            ['service' => 'Beta', 'amount' => 80000],
            ['service' => 'Zeta', 'amount' => 50000],
        ], $topServices);

        // Insurance mix reconciles with Patients summary
        $this->assertSame($summary['tiles']['insured_count'], $analytics['insurance_mix']['insured_count']);
        $this->assertSame($summary['tiles']['self_pay_count'], $analytics['insurance_mix']['self_pay_count']);
        $this->assertSame(50, $analytics['insurance_mix']['insured_pct']);
    }

    public function test_role_restrictions_and_invalid_range_validation(): void
    {
        foreach ([$this->receptionist, $this->dentist, $this->accountant] as $actor) {
            Sanctum::actingAs($actor);
            $this->getJson('/api/v1/dashboard/analytics?range=this_month')->assertForbidden();
        }

        Sanctum::actingAs($this->admin);
        $this->getJson('/api/v1/dashboard/analytics?range=invalid_range')->assertUnprocessable();
        $this->getJson('/api/v1/dashboard/analytics?range=12m')->assertOk();
    }
}
