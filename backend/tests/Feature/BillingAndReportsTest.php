<?php

namespace Tests\Feature;

use App\Enums\Role;
use App\Models\ExpenseCategory;
use App\Models\Patient;
use App\Models\TreatmentPlan;
use App\Models\User;
use Database\Seeders\BillingSeeder;
use Database\Seeders\SettingSeeder;
use Database\Seeders\UserSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class BillingAndReportsTest extends TestCase
{
    use RefreshDatabase;

    private Patient $patient;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed([UserSeeder::class, SettingSeeder::class, BillingSeeder::class]);

        $receptionist = User::where('role', Role::Receptionist)->firstOrFail();
        $this->patient = Patient::create([
            'patient_number' => 'TD-000701',
            'first_name' => 'Grace',
            'last_name' => 'Namukasa',
            'date_of_birth' => '1992-03-12',
            'gender' => 'female',
            'phone' => '+256 772 123 456',
            'registered_by' => $receptionist->id,
        ]);
    }

    public function test_invoice_math_double_billing_block_discount_limit_payments_reversals_and_pdfs(): void
    {
        $receptionist = User::where('role', Role::Receptionist)->firstOrFail();
        $accountant = User::where('role', Role::Accountant)->firstOrFail();
        $dentist = User::where('role', Role::Dentist)->where('is_active', true)->firstOrFail();

        $plan = TreatmentPlan::create([
            'patient_id' => $this->patient->id,
            'dentist_id' => $dentist->id,
            'title' => 'Endodontic Plan',
            'status' => 'in_progress',
        ]);
        $planItem = $plan->items()->create([
            'description' => 'Root Canal Therapy',
            'quantity' => 1,
            'unit_price' => 350000,
            'status' => 'completed',
            'completed_at' => now(),
        ]);

        // Receptionist cannot exceed discount_approval_limit (50,000 UGX) => 422
        $this->actingAs($receptionist)->postJson('/api/v1/invoices', [
            'patient_id' => $this->patient->id,
            'due_date' => now()->addDays(7)->toDateString(),
            'discount_amount' => 75000,
            'items' => [
                ['treatment_plan_item_id' => $planItem->id, 'description' => 'Root Canal Therapy', 'quantity' => 1, 'unit_price' => 350000],
            ],
        ])->assertStatus(422);

        // Accountant creates invoice with 50,000 discount + 100,000 insurance => total 200,000 UGX
        $invRes = $this->actingAs($accountant)->postJson('/api/v1/invoices', [
            'patient_id' => $this->patient->id,
            'due_date' => now()->addDays(7)->toDateString(),
            'discount_amount' => 50000,
            'discount_reason' => 'Returning patient',
            'insurance_amount' => 100000,
            'insurance_provider_name' => 'UAP Old Mutual Uganda',
            'items' => [
                ['treatment_plan_item_id' => $planItem->id, 'description' => 'Root Canal Therapy', 'quantity' => 1, 'unit_price' => 350000],
            ],
        ]);
        $invRes->assertCreated()
            ->assertJsonPath('data.subtotal', 350000)
            ->assertJsonPath('data.total', 200000)
            ->assertJsonPath('data.balance', 200000)
            ->assertJsonPath('data.status', 'issued');

        $invoiceId = $invRes->json('data.id');

        // Listing invoices with status=all & invoice_type=all must return invoices (not filter where status='all')
        $this->actingAs($accountant)
            ->getJson('/api/v1/invoices?status=all&invoice_type=all')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $invoiceId);

        // Attempting to bill the same treatment_plan_item_id again => 409 Conflict
        $this->actingAs($accountant)->postJson('/api/v1/invoices', [
            'patient_id' => $this->patient->id,
            'due_date' => now()->addDays(7)->toDateString(),
            'items' => [
                ['treatment_plan_item_id' => $planItem->id, 'description' => 'Root Canal Therapy', 'quantity' => 1, 'unit_price' => 350000],
            ],
        ])->assertStatus(409);

        // Partial payment of 120,000 UGX via mobile_money => status partially_paid, balance 80,000
        $payRes = $this->actingAs($receptionist)->postJson("/api/v1/invoices/{$invoiceId}/payments", [
            'amount' => 120000,
            'method' => 'mobile_money',
            'reference' => 'MTN-99281',
        ]);
        $payRes->assertCreated()
            ->assertJsonPath('data.invoice.amount_paid', 120000)
            ->assertJsonPath('data.invoice.balance', 80000)
            ->assertJsonPath('data.invoice.status', 'partially_paid');

        $paymentId = $payRes->json('data.payment.id');

        $this->actingAs($dentist);
        foreach ([
            '/api/v1/invoices',
            "/api/v1/invoices/{$invoiceId}",
            "/api/v1/invoices/{$invoiceId}/pdf",
            '/api/v1/payments',
            "/api/v1/payments/{$paymentId}/receipt-pdf",
            '/api/v1/reports/revenue',
            '/api/v1/dashboards/admin',
            '/api/v1/insurance-providers',
            "/api/v1/patients/{$this->patient->id}/insurances",
        ] as $endpoint) {
            $this->getJson($endpoint)->assertForbidden();
        }
        $this->getJson('/api/v1/patients')
            ->assertOk()->assertJsonCount(1, 'data')->assertJsonMissingPath('data.0.outstanding_balance');
        $this->getJson("/api/v1/patients/{$this->patient->id}")
            ->assertOk()->assertJsonMissingPath('data.outstanding_balance')->assertJsonMissingPath('data.latest_invoice');
        $this->getJson("/api/v1/patients/{$this->patient->id}/treatment-plans")
            ->assertOk()->assertJsonMissingPath('data.0.items.0.unit_price')
            ->assertJsonMissingPath('data.0.items.0.billed_invoice_id');
        $this->getJson('/api/v1/services')->assertOk()->assertJsonMissingPath('data.0.default_price');
        $this->actingAs($receptionist)->getJson("/api/v1/patients/{$this->patient->id}")
            ->assertOk()->assertJsonPath('data.outstanding_balance', 80000);

        // Overpayment rejected (422)
        $this->actingAs($receptionist)->postJson("/api/v1/invoices/{$invoiceId}/payments", [
            'amount' => 90000,
            'method' => 'cash',
        ])->assertStatus(422);

        // Server-side PDF invoice and narrow receipt return application/pdf
        $this->actingAs($accountant)->get("/api/v1/invoices/{$invoiceId}/pdf")
            ->assertOk()
            ->assertHeader('content-type', 'application/pdf');
        $this->actingAs($accountant)->get("/api/v1/payments/{$paymentId}/receipt-pdf?format=narrow")
            ->assertOk()
            ->assertHeader('content-type', 'application/pdf');

        // Payment reversal creates negative entry and restores balance to 200,000
        $revRes = $this->actingAs($accountant)->postJson("/api/v1/payments/{$paymentId}/reverse", [
            'reason' => 'Duplicate mobile money entry',
        ]);
        $revRes->assertOk()
            ->assertJsonPath('data.amount_paid', 0)
            ->assertJsonPath('data.balance', 200000)
            ->assertJsonPath('data.status', 'issued');

        // Voiding invoice now succeeds and releases treatment plan item
        $this->actingAs($accountant)->postJson("/api/v1/invoices/{$invoiceId}/void", [
            'reason' => 'Issued to wrong insurance plan',
        ])->assertOk()->assertJsonPath('data.status', 'void');
    }

    public function test_expenses_and_profit_loss_reports_are_exact_and_restricted_to_admin_and_accountant(): void
    {
        $accountant = User::where('role', Role::Accountant)->firstOrFail();
        $dentist = User::where('role', Role::Dentist)->where('is_active', true)->firstOrFail();

        // Dentist gets 403 on expenses & reports
        $this->actingAs($dentist)->getJson('/api/v1/expenses')->assertForbidden();
        $this->actingAs($dentist)->getJson('/api/v1/reports/profit-loss')->assertForbidden();

        // Create invoice + payment (250,000 UGX)
        $inv = $this->actingAs($accountant)->postJson('/api/v1/invoices', [
            'patient_id' => $this->patient->id,
            'due_date' => now()->toDateString(),
            'items' => [
                ['description' => 'Scaling & Polishing', 'quantity' => 1, 'unit_price' => 250000],
            ],
        ])->assertCreated();
        $invId = $inv->json('data.id');

        $this->actingAs($accountant)->postJson("/api/v1/invoices/{$invId}/payments", [
            'amount' => 250000,
            'method' => 'cash',
        ])->assertCreated();

        // Record expense (70,000 UGX)
        $cat = ExpenseCategory::firstOrFail();
        $this->actingAs($accountant)->postJson('/api/v1/expenses', [
            'expense_category_id' => $cat->id,
            'description' => 'Gloves and sterilization pouches',
            'amount' => 70000,
            'expense_date' => now()->toDateString(),
            'payment_method' => 'cash',
        ])->assertCreated();

        // Profit & Loss exact integer totals: 250,000 - 70,000 = 180,000
        $today = now()->toDateString();
        $this->actingAs($accountant)->getJson("/api/v1/reports/profit-loss?from={$today}&to={$today}")
            ->assertOk()
            ->assertJsonPath('data.totalIncome', 250000)
            ->assertJsonPath('data.totalExpenses', 70000)
            ->assertJsonPath('data.netIncome', 180000);

        $this->actingAs($accountant)->getJson("/api/v1/reports/daily-cash-summary?date={$today}")
            ->assertOk()
            ->assertJsonPath('data.cash_collected', 250000)
            ->assertJsonPath('data.cash_expenses', 70000)
            ->assertJsonPath('data.net_cash_on_hand', 180000);
    }
}
