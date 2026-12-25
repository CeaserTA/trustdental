<?php

namespace Tests\Feature;

use App\Enums\Role;
use App\Events\WaiverRequested;
use App\Models\Appointment;
use App\Models\AuditLog;
use App\Models\DentistShift;
use App\Models\InsuranceProvider;
use App\Models\Invoice;
use App\Models\Patient;
use App\Models\PatientInsurance;
use App\Models\Payment;
use App\Models\Service;
use App\Models\Setting;
use App\Models\TreatmentPlan;
use App\Models\TreatmentPlanItem;
use App\Models\User;
use App\Models\Visit;
use App\Models\WaiverRequest;
use App\Services\AppointmentService;
use Carbon\CarbonImmutable;
use Database\Seeders\BillingSeeder;
use Database\Seeders\WebsiteContentSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Event;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class ConsultationGateTest extends TestCase
{
    use RefreshDatabase;

    private User $admin;
    private User $reception;
    private User $dentist;
    private User $dentist2;
    private User $accountant;
    private Patient $patient;
    private Service $consService;
    private Service $fillingService;

    protected function setUp(): void
    {
        parent::setUp();
        date_default_timezone_set('UTC');

        $this->seed(WebsiteContentSeeder::class);
        $this->seed(BillingSeeder::class);

        $this->consService = Service::where('code', 'CONS-01')->firstOrFail();
        $this->fillingService = Service::where('code', 'FILL-01')->firstOrFail();

        Setting::updateOrCreate(['key' => 'consultation_fee_required'], ['value' => '1']);
        Setting::updateOrCreate(['key' => 'consultation_service_id'], ['value' => (string) $this->consService->id]);

        $this->admin = User::factory()->create(['name' => 'Admin User', 'role' => Role::Admin, 'is_active' => true]);
        $this->reception = User::factory()->create(['name' => 'Reception User', 'role' => Role::Receptionist, 'is_active' => true]);
        $this->accountant = User::factory()->create(['name' => 'Accountant User', 'role' => Role::Accountant, 'is_active' => true]);
        $this->dentist = User::factory()->create(['name' => 'Dr. One', 'role' => Role::Dentist, 'schedule_mode' => 'weekly', 'is_active' => true]);
        $this->dentist2 = User::factory()->create(['name' => 'Dr. Two', 'role' => Role::Dentist, 'schedule_mode' => 'weekly', 'is_active' => true]);

        foreach ([$this->dentist, $this->dentist2] as $d) {
            foreach ([1, 2, 3, 4, 5, 6] as $day) {
                DentistShift::create([
                    'user_id' => $d->id,
                    'weekday' => $day,
                    'start_time' => '08:00',
                    'end_time' => '17:00',
                ]);
            }
        }

        $this->patient = Patient::create([
            'patient_number' => 'TD-000801',
            'first_name' => 'Grace',
            'last_name' => 'Namukasa',
            'date_of_birth' => '1992-05-14',
            'gender' => 'female',
            'phone' => '+256772111222',
            'registered_by' => $this->admin->id,
        ]);
    }

    private function freeze(string $kampala): void
    {
        $this->travelTo(CarbonImmutable::parse($kampala));
    }

    private function appt(string $startKampala, string $status = 'scheduled', ?User $dentist = null): Appointment
    {
        $start = CarbonImmutable::parse($startKampala);

        return Appointment::create([
            'patient_id' => $this->patient->id,
            'dentist_id' => ($dentist ?? $this->dentist)->id,
            'starts_at' => AppointmentService::calendarInput($start->toIso8601String()),
            'ends_at' => AppointmentService::calendarInput($start->addMinutes(30)->toIso8601String()),
            'status' => $status,
            'reason' => 'Routine check-up',
            'created_by' => $this->admin->id,
        ]);
    }

    private function checkIn(Appointment $appt): Visit
    {
        Sanctum::actingAs($this->reception);
        $res = $this->postJson("/api/v1/appointments/{$appt->id}/check-in")->assertCreated();

        return Visit::findOrFail($res->json('data.id'));
    }

    public function test_checkin_creates_consultation_invoice_atomically_and_copies_price(): void
    {
        $this->freeze('2027-01-12T09:00:00+03:00');
        $appt = $this->appt('2027-01-12T10:00:00+03:00');

        Sanctum::actingAs($this->reception);
        $res = $this->postJson("/api/v1/appointments/{$appt->id}/check-in")->assertCreated();
        $res->assertJsonPath('data.status', 'awaiting_consultation_fee')
            ->assertJsonPath('data.consultation_required', true)
            ->assertJsonPath('data.consultation_fee_amount', 50000)
            ->assertJsonPath('data.consultation_balance', 50000)
            ->assertJsonPath('data.consultation_invoice_status', 'issued');

        $visit = Visit::findOrFail($res->json('data.id'));
        $invoice = Invoice::findOrFail($visit->consultation_invoice_id);
        $this->assertSame('consultation', $invoice->invoice_type);
        $this->assertSame($visit->id, $invoice->visit_id);
        $this->assertSame(50000, $invoice->total);
        $this->assertSame('2027-01-12', $invoice->due_date->format('Y-m-d'));

        // Later price change on CONS-01 does NOT affect the already-created consultation invoice
        $this->consService->update(['default_price' => 80000]);
        $this->assertSame(50000, $invoice->fresh()->total);
        $this->assertSame(50000, $invoice->items()->first()->unit_price);
    }

    public function test_checkin_rolls_back_atomically_when_consultation_invoice_creation_fails(): void
    {
        $this->freeze('2027-01-12T09:00:00+03:00');
        $appt = $this->appt('2027-01-12T10:00:00+03:00');

        // Deactivate consultation service so invoice creation fails
        $this->consService->update(['is_active' => false]);

        Sanctum::actingAs($this->reception);
        $this->postJson("/api/v1/appointments/{$appt->id}/check-in")->assertStatus(422);

        $this->assertSame(0, Visit::where('appointment_id', $appt->id)->count());
        $this->assertSame('scheduled', $appt->fresh()->status);
        $this->assertSame(0, Invoice::count());
    }

    public function test_start_blocked_unless_cleared_even_on_direct_api_request_and_defence_in_depth(): void
    {
        $this->freeze('2027-01-12T09:00:00+03:00');
        $appt = $this->appt('2027-01-12T10:00:00+03:00');
        $visit = $this->checkIn($appt);

        // Dentist direct API call to /start while awaiting_consultation_fee -> 409
        Sanctum::actingAs($this->dentist);
        $this->postJson("/api/v1/visits/{$visit->id}/start")->assertStatus(409);
        Sanctum::actingAs($this->admin);
        $this->postJson("/api/v1/visits/{$visit->id}/start")->assertStatus(409);

        // Defence in depth: even if DB status were manually tampered to waiting_for_doctor without clearance
        Visit::whereKey($visit->id)->update(['status' => Visit::STATUS_WAITING_FOR_DOCTOR]);
        Sanctum::actingAs($this->dentist);
        $this->postJson("/api/v1/visits/{$visit->id}/start")
            ->assertStatus(409)
            ->assertJsonPath('message', 'The consultation fee has not been cleared.');
    }

    public function test_partial_payment_does_not_clear_full_payment_clears_and_reversals_behave_correctly(): void
    {
        $this->freeze('2027-01-12T09:00:00+03:00');
        $appt = $this->appt('2027-01-12T10:00:00+03:00');
        $visit = $this->checkIn($appt);
        $invoiceId = $visit->consultation_invoice_id;

        Sanctum::actingAs($this->reception);

        // Partial payment (20,000 of 50,000) does NOT clear
        $p1Res = $this->postJson("/api/v1/invoices/{$invoiceId}/payments", [
            'amount' => 20000,
            'method' => 'cash',
        ])->assertCreated();
        $p1Id = $p1Res->json('data.payment.id');

        $visit->refresh();
        $this->assertSame(Visit::STATUS_AWAITING_CONSULTATION_FEE, $visit->status);
        $this->assertNull($visit->consultation_cleared_at);

        // Remaining payment (30,000) clears and moves visit to waiting_for_doctor
        $p2Res = $this->postJson("/api/v1/invoices/{$invoiceId}/payments", [
            'amount' => 30000,
            'method' => 'mobile_money',
            'reference' => 'MTN-991',
        ])->assertCreated();
        $p2Id = $p2Res->json('data.payment.id');

        $visit->refresh();
        $this->assertSame(Visit::STATUS_WAITING_FOR_DOCTOR, $visit->status);
        $this->assertSame(Visit::CLEARED_PAYMENT, $visit->consultation_cleared_via);
        $this->assertNotNull($visit->consultation_cleared_at);
        $this->assertDatabaseHas('audit_logs', [
            'action' => 'consultation_cleared',
            'auditable_id' => $visit->id,
        ]);

        // Reversal while still waiting_for_doctor moves visit BACK to awaiting_consultation_fee
        Sanctum::actingAs($this->admin);
        $this->postJson("/api/v1/payments/{$p2Id}/reverse", ['reason' => 'Wrong mobile money ref'])->assertOk();
        $visit->refresh();
        $this->assertSame(Visit::STATUS_AWAITING_CONSULTATION_FEE, $visit->status);
        $this->assertNull($visit->consultation_cleared_at);
        $this->assertNull($visit->consultation_cleared_via);

        // Pay again -> waiting_for_doctor -> dentist starts -> with_doctor
        Sanctum::actingAs($this->reception);
        $p3Res = $this->postJson("/api/v1/invoices/{$invoiceId}/payments", [
            'amount' => 30000,
            'method' => 'cash',
        ])->assertCreated();
        $p3Id = $p3Res->json('data.payment.id');

        Sanctum::actingAs($this->dentist);
        $this->postJson("/api/v1/visits/{$visit->id}/start")->assertOk()->assertJsonPath('data.status', 'with_doctor');

        // Reversal AFTER doctor started must be rejected with 409
        Sanctum::actingAs($this->admin);
        $this->postJson("/api/v1/payments/{$p3Id}/reverse", ['reason' => 'Late refund attempt'])
            ->assertStatus(409);
        $this->postJson("/api/v1/payments/{$p1Id}/reverse", ['reason' => 'Late refund attempt'])
            ->assertStatus(409);
    }

    public function test_insurance_clearance_rules_and_success_flow(): void
    {
        $this->freeze('2027-01-12T09:00:00+03:00');
        $appt = $this->appt('2027-01-12T10:00:00+03:00');
        $visit = $this->checkIn($appt);

        $coveringProvider = InsuranceProvider::where('name', 'UAP Old Mutual Uganda')->firstOrFail();
        $coveringProvider->update(['covers_consultation' => true, 'is_active' => true]);

        $nonCoveringProvider = InsuranceProvider::where('name', 'AAR Health Services')->firstOrFail();
        $nonCoveringProvider->update(['covers_consultation' => false, 'is_active' => true]);

        $inactiveIns = PatientInsurance::create([
            'patient_id' => $this->patient->id,
            'insurance_provider_id' => $coveringProvider->id,
            'member_number' => 'UAP-OLD',
            'is_active' => false,
        ]);
        $nonCoveringIns = PatientInsurance::create([
            'patient_id' => $this->patient->id,
            'insurance_provider_id' => $nonCoveringProvider->id,
            'member_number' => 'AAR-001',
            'is_active' => true,
        ]);
        $validIns = PatientInsurance::create([
            'patient_id' => $this->patient->id,
            'insurance_provider_id' => $coveringProvider->id,
            'member_number' => 'UAP-ACTIVE',
            'verification_status' => PatientInsurance::VERIFICATION_VERIFIED,
            'verified_by' => $this->reception->id,
            'verified_at' => now(),
            'verification_note' => 'Verified active card on portal',
            'is_active' => true,
        ]);

        // Dentist and Accountant cannot clear by insurance
        Sanctum::actingAs($this->dentist);
        $this->postJson("/api/v1/visits/{$visit->id}/consultation/insurance-clear", [
            'patient_insurance_id' => $validIns->id,
            'card_seen' => true,
        ])->assertForbidden();
        Sanctum::actingAs($this->accountant);
        $this->postJson("/api/v1/visits/{$visit->id}/consultation/insurance-clear", [
            'patient_insurance_id' => $validIns->id,
            'card_seen' => true,
        ])->assertForbidden();

        // Inactive insurance & non-covering provider rejected with 422
        Sanctum::actingAs($this->reception);
        $this->postJson("/api/v1/visits/{$visit->id}/consultation/insurance-clear", [
            'patient_insurance_id' => $inactiveIns->id,
            'card_seen' => true,
        ])->assertStatus(422);
        $this->postJson("/api/v1/visits/{$visit->id}/consultation/insurance-clear", [
            'patient_insurance_id' => $nonCoveringIns->id,
            'card_seen' => true,
        ])->assertStatus(422);

        // Success sets insurance_amount = 50000, total = 0, status = paid, moves visit to waiting_for_doctor
        $this->postJson("/api/v1/visits/{$visit->id}/consultation/insurance-clear", [
            'patient_insurance_id' => $validIns->id,
            'card_seen' => true,
        ])->assertOk()
            ->assertJsonPath('data.status', 'waiting_for_doctor')
            ->assertJsonPath('data.consultation_cleared_via', 'insurance');

        $inv = Invoice::findOrFail($visit->consultation_invoice_id);
        $this->assertSame(50000, $inv->insurance_amount);
        $this->assertSame('UAP Old Mutual Uganda', $inv->insurance_provider_name);
        $this->assertSame(0, $inv->total);
        $this->assertSame(0, $inv->balance);
        $this->assertSame('paid', $inv->status);
        $this->assertDatabaseHas('audit_logs', ['action' => 'insured_clearance', 'auditable_id' => $visit->id]);

        // Cannot clear by insurance if payments already exist
        $appt2 = $this->appt('2027-01-12T11:00:00+03:00');
        $visit2 = $this->checkIn($appt2);
        $this->postJson("/api/v1/invoices/{$visit2->consultation_invoice_id}/payments", [
            'amount' => 10000,
            'method' => 'cash',
        ])->assertCreated();
        $this->postJson("/api/v1/visits/{$visit2->id}/consultation/insurance-clear", [
            'patient_insurance_id' => $validIns->id,
            'card_seen' => true,
        ])->assertStatus(409);
    }

    public function test_waiver_is_admin_only_enforces_reason_and_blocks_with_payments(): void
    {
        $this->freeze('2027-01-12T09:00:00+03:00');
        $appt = $this->appt('2027-01-12T10:00:00+03:00');
        $visit = $this->checkIn($appt);

        foreach ([$this->reception, $this->dentist, $this->accountant] as $nonAdmin) {
            Sanctum::actingAs($nonAdmin);
            $this->postJson("/api/v1/visits/{$visit->id}/consultation/waive", [
                'reason' => 'Emergency bleeding',
            ])->assertForbidden();
        }

        // Reason < 5 chars -> 422
        Sanctum::actingAs($this->admin);
        $this->postJson("/api/v1/visits/{$visit->id}/consultation/waive", ['reason' => 'Hey'])
            ->assertStatus(422);

        // Success voids invoice & clears visit
        $this->postJson("/api/v1/visits/{$visit->id}/consultation/waive", [
            'reason' => 'Severe trauma emergency',
        ])->assertOk()
            ->assertJsonPath('data.status', 'waiting_for_doctor')
            ->assertJsonPath('data.consultation_cleared_via', 'waiver');

        $inv = Invoice::findOrFail($visit->consultation_invoice_id);
        $this->assertSame('void', $inv->status);
        $this->assertSame('Waived by Admin: Severe trauma emergency', $inv->void_reason);
        $this->assertDatabaseHas('audit_logs', ['action' => 'consultation_waived', 'auditable_id' => $visit->id]);

        // Blocked if partial payment exists
        $appt2 = $this->appt('2027-01-12T11:00:00+03:00');
        $visit2 = $this->checkIn($appt2);
        Sanctum::actingAs($this->reception);
        $this->postJson("/api/v1/invoices/{$visit2->consultation_invoice_id}/payments", [
            'amount' => 10000,
            'method' => 'cash',
        ])->assertCreated();
        Sanctum::actingAs($this->admin);
        $this->postJson("/api/v1/visits/{$visit2->id}/consultation/waive", [
            'reason' => 'Emergency follow-up',
        ])->assertStatus(409);
    }

    public function test_emergency_waiver_request_approve_reject_and_one_pending_rule(): void
    {
        Event::fake([WaiverRequested::class]);

        $this->freeze('2027-01-12T09:00:00+03:00');
        $appt = $this->appt('2027-01-12T10:00:00+03:00');
        $visit = $this->checkIn($appt);

        // Accountant forbidden
        Sanctum::actingAs($this->accountant);
        $this->postJson("/api/v1/visits/{$visit->id}/consultation/waiver-request", [
            'reason' => 'Emergency swelling',
        ])->assertForbidden();

        // Receptionist requests waiver
        Sanctum::actingAs($this->reception);
        $reqRes = $this->postJson("/api/v1/visits/{$visit->id}/consultation/waiver-request", [
            'reason' => 'Acute abscess pain',
        ])->assertCreated();
        $reqId = $reqRes->json('data.id');
        Event::assertDispatched(WaiverRequested::class, fn ($e) => $e->waiverRequest->id === $reqId);

        // Second pending request on same visit blocked (409)
        Sanctum::actingAs($this->dentist);
        $this->postJson("/api/v1/visits/{$visit->id}/consultation/waiver-request", [
            'reason' => 'Duplicate request',
        ])->assertStatus(409);

        // Non-Admin cannot list/approve/reject waiver requests
        Sanctum::actingAs($this->reception);
        $this->getJson('/api/v1/waiver-requests?status=pending')->assertForbidden();
        $this->postJson("/api/v1/waiver-requests/{$reqId}/approve")->assertForbidden();
        $this->postJson("/api/v1/waiver-requests/{$reqId}/reject", ['note' => 'No'])->assertForbidden();

        // Admin lists pending -> count 1
        Sanctum::actingAs($this->admin);
        $this->getJson('/api/v1/waiver-requests?status=pending')
            ->assertOk()
            ->assertJsonPath('meta.count', 1)
            ->assertJsonPath('meta.pending_count', 1);

        // Reject requires note; rejecting leaves visit awaiting_consultation_fee
        $this->postJson("/api/v1/waiver-requests/{$reqId}/reject", [])->assertStatus(422);
        $this->postJson("/api/v1/waiver-requests/{$reqId}/reject", ['note' => 'Ask patient to pay deposit'])
            ->assertOk()
            ->assertJsonPath('data.status', 'rejected');
        $this->assertSame(Visit::STATUS_AWAITING_CONSULTATION_FEE, $visit->fresh()->status);
        $this->assertDatabaseHas('audit_logs', ['action' => 'waiver_rejected', 'auditable_id' => $reqId]);

        // Now dentist submits a new request and Admin approves it
        Sanctum::actingAs($this->dentist);
        $req2Id = $this->postJson("/api/v1/visits/{$visit->id}/consultation/waiver-request", [
            'reason' => 'Bleeding post extraction',
        ])->assertCreated()->json('data.id');

        Sanctum::actingAs($this->admin);
        $this->postJson("/api/v1/waiver-requests/{$req2Id}/approve", ['note' => 'Approved by director'])
            ->assertOk()
            ->assertJsonPath('data.waiver_request.status', 'approved')
            ->assertJsonPath('data.visit.status', 'waiting_for_doctor')
            ->assertJsonPath('data.visit.consultation_cleared_via', 'waiver');
        $this->assertDatabaseHas('audit_logs', ['action' => 'waiver_approved', 'auditable_id' => $req2Id]);
    }

    public function test_same_day_returning_patient_credit_and_no_double_charge(): void
    {
        $this->freeze('2027-01-12T09:00:00+03:00');
        $appt1 = $this->appt('2027-01-12T09:30:00+03:00');
        $visit1 = $this->checkIn($appt1);
        $origInvoiceId = $visit1->consultation_invoice_id;

        // Patient pays consultation fee in full, then leaves before seeing doctor
        Sanctum::actingAs($this->reception);
        $this->postJson("/api/v1/invoices/{$origInvoiceId}/payments", [
            'amount' => 50000,
            'method' => 'cash',
        ])->assertCreated();
        $this->postJson("/api/v1/visits/{$visit1->id}/leave", ['reason' => 'Had to run an errand'])
            ->assertOk();

        $visit1->refresh();
        $this->assertTrue($visit1->needs_admin_review);
        $this->assertSame('paid', Invoice::findOrFail($origInvoiceId)->status);
        $this->assertSame(0, Invoice::findOrFail($origInvoiceId)->balance);

        // Patient returns later the same day as walk-in -> credited automatically, NO second invoice!
        $this->freeze('2027-01-12T11:30:00+03:00');
        $walkInRes = $this->postJson('/api/v1/visits/walk-in', [
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentist->id,
            'reason' => 'Returned for consultation',
        ])->assertCreated();

        $walkInRes->assertJsonPath('data.status', 'waiting_for_doctor')
            ->assertJsonPath('data.consultation_cleared_via', 'credit')
            ->assertJsonPath('data.consultation_invoice_id', $origInvoiceId)
            ->assertJsonPath('data.credited_from_visit_id', $visit1->id);

        // Still only ONE consultation invoice in DB, and earlier visit review flag is resolved
        $this->assertSame(1, Invoice::where('invoice_type', 'consultation')->count());
        $this->assertFalse($visit1->fresh()->needs_admin_review);

        // A third visit on the same day cannot reuse the already-credited visit1 again
        $walkIn2 = $this->postJson('/api/v1/visits/walk-in', [
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentist2->id,
            'reason' => 'Second return',
        ])->assertCreated();
        $walkIn2->assertJsonPath('data.status', 'awaiting_consultation_fee');
        $this->assertSame(2, Invoice::where('invoice_type', 'consultation')->count());
    }

    public function test_leave_undo_needing_review_and_end_of_day_command(): void
    {
        $this->freeze('2027-01-12T09:00:00+03:00');

        // 1. Leave without payment -> auto-voids consultation invoice
        $a1 = $this->appt('2027-01-12T09:30:00+03:00');
        $v1 = $this->checkIn($a1);
        Sanctum::actingAs($this->reception);
        $this->postJson("/api/v1/visits/{$v1->id}/leave", ['reason' => 'Too expensive'])->assertOk();
        $inv1 = Invoice::findOrFail($v1->consultation_invoice_id);
        $this->assertSame('void', $inv1->status);
        $this->assertSame('Left before being seen', $inv1->void_reason);
        $this->assertFalse($v1->fresh()->needs_admin_review);

        // 2. Undo without payment -> auto-voids consultation invoice
        $a2 = $this->appt('2027-01-12T10:00:00+03:00', 'confirmed');
        $v2 = $this->checkIn($a2);
        $this->postJson("/api/v1/visits/{$v2->id}/undo-check-in", ['reason' => 'Wrong patient'])->assertOk();
        $this->assertSame('void', Invoice::findOrFail($v2->consultation_invoice_id)->status);
        $this->assertSame('confirmed', $a2->fresh()->status);

        // 3. Undo WITH payment -> 409 conflict
        $a3 = $this->appt('2027-01-12T10:30:00+03:00');
        $v3 = $this->checkIn($a3);
        $this->postJson("/api/v1/invoices/{$v3->consultation_invoice_id}/payments", [
            'amount' => 50000,
            'method' => 'cash',
        ])->assertCreated();
        $this->postJson("/api/v1/visits/{$v3->id}/undo-check-in", ['reason' => 'Mistake'])
            ->assertStatus(409)
            ->assertJsonPath('message', 'A payment was recorded. Mark the patient as left, or ask an Admin to reverse the payment.');

        // 4. Leave WITH payment -> needs_admin_review, visible on /visits/needing-review, Admin resolves
        $this->postJson("/api/v1/visits/{$v3->id}/leave", ['reason' => 'Could not wait'])->assertOk();
        Sanctum::actingAs($this->reception);
        $this->getJson('/api/v1/visits/needing-review')->assertForbidden();
        Sanctum::actingAs($this->admin);
        $this->getJson('/api/v1/visits/needing-review')
            ->assertOk()
            ->assertJsonPath('meta.count', 1)
            ->assertJsonPath('data.0.visit_id', $v3->id)
            ->assertJsonPath('data.0.amount_paid', 50000);
        $this->postJson("/api/v1/visits/{$v3->id}/resolve-review", ['note' => 'Patient confirmed credit for tomorrow'])
            ->assertOk();
        $this->assertFalse($v3->fresh()->needs_admin_review);

        // 5. End-of-day command closes awaiting_consultation_fee visits (fresh patient) and voids unpaid invoice
        $otherPatient = Patient::create([
            'patient_number' => 'TD-000802',
            'first_name' => 'Moses',
            'last_name' => 'Okello',
            'date_of_birth' => '1988-03-10',
            'gender' => 'male',
            'phone' => '+256772333444',
            'registered_by' => $this->admin->id,
        ]);
        $a4 = Appointment::create([
            'patient_id' => $otherPatient->id,
            'dentist_id' => $this->dentist->id,
            'starts_at' => AppointmentService::calendarInput('2027-01-12T15:00:00+03:00'),
            'ends_at' => AppointmentService::calendarInput('2027-01-12T15:30:00+03:00'),
            'status' => 'scheduled',
            'reason' => 'Evening check-up',
            'created_by' => $this->admin->id,
        ]);
        $v4 = $this->checkIn($a4);
        $this->assertSame(Visit::STATUS_AWAITING_CONSULTATION_FEE, $v4->status);
        $this->freeze('2027-01-12T17:45:00+03:00');
        Artisan::call('clinic:close-unseen-visits');

        $this->assertSame(Visit::STATUS_LEFT_WITHOUT_BEING_SEEN, $v4->fresh()->status);
        $this->assertSame('void', Invoice::findOrFail($v4->consultation_invoice_id)->status);
        $this->assertSame('Left before being seen', Invoice::findOrFail($v4->consultation_invoice_id)->void_reason);
    }

    public function test_invoice_guards_and_treatment_plan_completion_requires_with_doctor_visit(): void
    {
        $this->freeze('2027-01-12T09:00:00+03:00');
        $appt = $this->appt('2027-01-12T10:00:00+03:00');
        $visit = $this->checkIn($appt);
        $consInv = Invoice::findOrFail($visit->consultation_invoice_id);

        // Discount on consultation-type invoice rejected (422) for EVERY role
        foreach ([$this->admin, $this->accountant, $this->reception] as $actor) {
            Sanctum::actingAs($actor);
            $this->postJson('/api/v1/invoices', [
                'patient_id' => $this->patient->id,
                'invoice_type' => 'consultation',
                'discount_amount' => 5000,
                'items' => [[
                    'service_id' => $this->consService->id,
                    'description' => 'General Dental Consultation',
                    'quantity' => 1,
                    'unit_price' => 50000,
                ]],
            ])->assertStatus(422);
        }

        // Manual general invoice including CONS-01 blocked (409 naming existing consultation invoice) while visit open
        Sanctum::actingAs($this->reception);
        $this->postJson('/api/v1/invoices', [
            'patient_id' => $this->patient->id,
            'items' => [[
                'service_id' => $this->consService->id,
                'description' => 'General Dental Consultation',
                'quantity' => 1,
                'unit_price' => 50000,
            ]],
        ])->assertStatus(409)
            ->assertJsonPath('message', "This patient already has consultation invoice {$consInv->invoice_number} for an open visit.");

        // Treatment plan completion requires a with_doctor visit
        $plan = TreatmentPlan::create([
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentist->id,
            'title' => 'Filling plan',
            'status' => 'accepted',
        ]);
        $item1 = TreatmentPlanItem::create([
            'treatment_plan_id' => $plan->id,
            'service_id' => $this->fillingService->id,
            'description' => 'Composite Tooth Filling',
            'quantity' => 1,
            'unit_price' => 150000,
            'status' => 'planned',
        ]);
        $item2 = TreatmentPlanItem::create([
            'treatment_plan_id' => $plan->id,
            'service_id' => $this->fillingService->id,
            'description' => 'Second Filling',
            'quantity' => 1,
            'unit_price' => 150000,
            'status' => 'planned',
        ]);

        // Dentist without with_doctor visit -> 409 "Start the visit first."
        Sanctum::actingAs($this->dentist);
        $this->patchJson("/api/v1/treatment-plan-items/{$item1->id}/complete")
            ->assertStatus(409)
            ->assertJsonPath('message', 'Start the visit first.');

        // Admin without with_doctor visit and no historical_reason -> 409; WITH historical_reason -> 200 & audited
        Sanctum::actingAs($this->admin);
        $this->patchJson("/api/v1/treatment-plan-items/{$item2->id}/complete")
            ->assertStatus(409);
        $this->patchJson("/api/v1/treatment-plan-items/{$item2->id}/complete", [
            'historical_reason' => 'Completed prior to system migration',
        ])->assertOk()->assertJsonPath('data.status', 'completed');
        $this->assertDatabaseHas('audit_logs', [
            'action' => 'treatment_plan_item_historical_completed',
            'auditable_id' => $item2->id,
        ]);

        // Pay consultation -> start visit -> dentist completes item1 and visit_id attaches automatically
        Sanctum::actingAs($this->reception);
        $this->postJson("/api/v1/invoices/{$consInv->id}/payments", ['amount' => 50000, 'method' => 'cash'])->assertCreated();
        Sanctum::actingAs($this->dentist);
        $this->postJson("/api/v1/visits/{$visit->id}/start")->assertOk();
        $this->patchJson("/api/v1/treatment-plan-items/{$item1->id}/complete")
            ->assertOk()
            ->assertJsonPath('data.status', 'completed')
            ->assertJsonPath('data.visit_id', $visit->id);
    }

    public function test_grandfathered_visits_setting_off_and_exceptions_report_reconciles_with_audit_log(): void
    {
        $this->freeze('2027-01-12T09:00:00+03:00');

        // 1. Grandfathered open visit (consultation_required = false) is NOT blocked from starting
        $grandfathered = Visit::create([
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentist->id,
            'status' => Visit::STATUS_WAITING_FOR_DOCTOR,
            'consultation_required' => false,
            'consultation_cleared_via' => Visit::CLEARED_NOT_REQUIRED,
            'source' => 'walk_in',
            'visited_at' => now(),
            'checked_in_at' => now(),
            'chief_complaint' => 'Grandfathered',
        ]);
        Sanctum::actingAs($this->dentist);
        $this->postJson("/api/v1/visits/{$grandfathered->id}/start")
            ->assertOk()
            ->assertJsonPath('data.status', 'with_doctor');

        // 2. One insurance clearance + one waiver -> exceptions report reconciles with audit log
        $provider = InsuranceProvider::where('name', 'UAP Old Mutual Uganda')->firstOrFail();
        $patIns = PatientInsurance::create([
            'patient_id' => $this->patient->id,
            'insurance_provider_id' => $provider->id,
            'member_number' => 'UAP-777',
            'verification_status' => PatientInsurance::VERIFICATION_VERIFIED,
            'verified_by' => $this->reception->id,
            'verified_at' => now(),
            'verification_note' => 'Confirmed active UAP cover',
            'is_active' => true,
        ]);

        $vIns = $this->checkIn($this->appt('2027-01-12T10:00:00+03:00'));
        Sanctum::actingAs($this->reception);
        $this->postJson("/api/v1/visits/{$vIns->id}/consultation/insurance-clear", [
            'patient_insurance_id' => $patIns->id,
            'card_seen' => true,
        ])->assertOk();

        $vWaiv = $this->checkIn($this->appt('2027-01-12T11:00:00+03:00'));
        Sanctum::actingAs($this->admin);
        $this->postJson("/api/v1/visits/{$vWaiv->id}/consultation/waive", [
            'reason' => 'Emergency patient',
        ])->assertOk();

        // Receptionist & Dentist forbidden on report; Accountant & Admin allowed
        Sanctum::actingAs($this->reception);
        $this->getJson('/api/v1/reports/consultation-exceptions?from=2027-01-01&to=2027-01-31')->assertForbidden();
        Sanctum::actingAs($this->dentist);
        $this->getJson('/api/v1/reports/consultation-exceptions?from=2027-01-01&to=2027-01-31')->assertForbidden();

        Sanctum::actingAs($this->accountant);
        $report = $this->getJson('/api/v1/reports/consultation-exceptions?from=2027-01-01&to=2027-01-31')
            ->assertOk()
            ->json('data');

        $this->assertSame(1, $report['totals']['insurance_count']);
        $this->assertSame(50000, $report['totals']['insurance_total']);
        $this->assertSame(1, $report['totals']['waiver_count']);
        $this->assertSame(50000, $report['totals']['waiver_total']);

        $auditInsTotal = AuditLog::where('action', 'insured_clearance')->get()->sum(fn ($l) => (int) ($l->new_values['amount'] ?? 0));
        $auditWaivTotal = AuditLog::where('action', 'consultation_waived')->get()->sum(fn ($l) => (int) ($l->new_values['amount'] ?? 0));
        $this->assertSame($auditInsTotal, $report['totals']['insurance_total']);
        $this->assertSame($auditWaivTotal, $report['totals']['waiver_total']);

        // Accountant gets 403 on queue actions
        $this->getJson('/api/v1/visits/queue')->assertForbidden();
        $this->postJson("/api/v1/visits/{$vIns->id}/leave", ['reason' => 'No'])->assertForbidden();

        // 3. Setting consultation_fee_required OFF restores old behavior
        Sanctum::actingAs($this->admin);
        $this->putJson('/api/v1/settings', ['consultation_fee_required' => false])->assertOk();
        $aOff = $this->appt('2027-01-12T15:00:00+03:00');
        Sanctum::actingAs($this->reception);
        $offRes = $this->postJson("/api/v1/appointments/{$aOff->id}/check-in")->assertCreated();
        $offRes->assertJsonPath('data.status', 'waiting_for_doctor')
            ->assertJsonPath('data.consultation_required', false)
            ->assertJsonPath('data.consultation_invoice_id', null);
    }
}
