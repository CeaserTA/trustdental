<?php

namespace Tests\Feature;

use App\Enums\Role;
use App\Models\Appointment;
use App\Models\AuditLog;
use App\Models\DentistShift;
use App\Models\DentistTimeOff;
use App\Models\Patient;
use App\Models\Setting;
use App\Models\User;
use App\Models\Visit;
use App\Services\AppointmentService;
use App\Services\VisitStateMachine;
use Carbon\CarbonImmutable;
use Database\Seeders\WebsiteContentSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class VisitSpineTest extends TestCase
{
    use RefreshDatabase;

    private User $admin;
    private User $reception;
    private User $dentist;
    private User $dentist2;
    private User $accountant;
    private Patient $patient;

    protected function setUp(): void
    {
        parent::setUp();
        date_default_timezone_set('UTC');
        $this->seed(WebsiteContentSeeder::class);

        $this->admin = User::factory()->create(['role' => Role::Admin, 'is_active' => true]);
        $this->reception = User::factory()->create(['role' => Role::Receptionist, 'is_active' => true]);
        $this->accountant = User::factory()->create(['role' => Role::Accountant, 'is_active' => true]);
        $this->dentist = User::factory()->create(['name' => 'Dr. One', 'role' => Role::Dentist, 'schedule_mode' => 'weekly', 'is_active' => true]);
        $this->dentist2 = User::factory()->create(['name' => 'Dr. Two', 'role' => Role::Dentist, 'schedule_mode' => 'weekly', 'is_active' => true]);

        foreach ([$this->dentist, $this->dentist2] as $d) {
            foreach ([1, 2, 3, 4, 5] as $day) {
                DentistShift::create(['user_id' => $d->id, 'weekday' => $day, 'start_time' => '08:00', 'end_time' => '17:00']);
            }
        }

        $this->patient = Patient::create([
            'patient_number' => 'TD-000701', 'first_name' => 'Joan', 'last_name' => 'Akello',
            'date_of_birth' => '1990-01-01', 'gender' => 'female', 'phone' => '+256772000111',
            'registered_by' => $this->admin->id,
        ]);

        // VisitSpineTest exercises the core visit spine without the consultation fee gate
        // (gated behavior is thoroughly tested in ConsultationGateTest).
        Setting::updateOrCreate(['key' => 'consultation_fee_required'], ['value' => '0']);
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
            'reason' => 'Toothache',
            'created_by' => $this->admin->id,
        ]);
    }

    private function checkIn(Appointment $a): Visit
    {
        Sanctum::actingAs($this->reception);
        $id = $this->postJson("/api/v1/appointments/{$a->id}/check-in")->assertSuccessful()->json('data.id');

        return Visit::findOrFail($id);
    }

    public function test_state_machine_transition_table_is_strict_and_table_driven(): void
    {
        $sm = new VisitStateMachine();
        $allowed = [
            ['awaiting_consultation_fee', 'waiting_for_doctor'],
            ['awaiting_consultation_fee', 'left_without_being_seen'],
            ['awaiting_consultation_fee', 'cancelled'],
            ['waiting_for_doctor', 'awaiting_consultation_fee'],
            ['waiting_for_doctor', 'with_doctor'], ['waiting_for_doctor', 'left_without_being_seen'],
            ['waiting_for_doctor', 'cancelled'], ['with_doctor', 'ready_for_billing'],
            ['ready_for_billing', 'with_doctor'], ['ready_for_billing', 'awaiting_payment'],
            ['ready_for_billing', 'awaiting_medicine'], ['ready_for_billing', 'completed'],
            ['awaiting_payment', 'ready_for_billing'], ['awaiting_payment', 'awaiting_medicine'],
            ['awaiting_payment', 'completed'],
            ['awaiting_medicine', 'awaiting_payment'], ['awaiting_medicine', 'completed'],
        ];
        foreach (Visit::STATUSES as $from) {
            foreach (Visit::STATUSES as $to) {
                $expected = in_array([$from, $to], $allowed, true);
                $this->assertSame($expected, $sm->canTransitionVisit($from, $to), "{$from} -> {$to}");
            }
        }
        foreach (Visit::TERMINAL_STATUSES as $t) {
            $this->assertEmpty(VisitStateMachine::VISIT_TRANSITIONS[$t]);
        }
    }

    public function test_checkin_creates_one_visit_is_idempotent_and_prefills_complaint(): void
    {
        $this->freeze('2027-01-12T09:00:00+03:00');
        $appt = $this->appt('2027-01-12T10:00:00+03:00');

        Sanctum::actingAs($this->reception);
        $first = $this->postJson("/api/v1/appointments/{$appt->id}/check-in")->assertCreated();
        $first->assertJsonPath('data.status', 'waiting_for_doctor')->assertJsonPath('data.chief_complaint', 'Toothache');
        $this->postJson("/api/v1/appointments/{$appt->id}/check-in")->assertOk();

        $this->assertSame(1, Visit::where('appointment_id', $appt->id)->count());
        $this->assertSame('checked_in', $appt->fresh()->status);
        $this->assertDatabaseHas('audit_logs', ['action' => 'visit_status_changed', 'auditable_type' => 'Visit']);
    }

    public function test_checkin_future_date_rejected_and_dentist_cannot_check_in(): void
    {
        $this->freeze('2027-01-12T09:00:00+03:00');
        $future = $this->appt('2027-01-13T10:00:00+03:00');
        Sanctum::actingAs($this->reception);
        $this->postJson("/api/v1/appointments/{$future->id}/check-in")->assertStatus(422);

        $today = $this->appt('2027-01-12T11:00:00+03:00');
        Sanctum::actingAs($this->dentist);
        $this->postJson("/api/v1/appointments/{$today->id}/check-in")->assertForbidden();
    }

    public function test_patch_status_cannot_set_visit_owned_statuses_and_completed_is_final(): void
    {
        $this->freeze('2027-01-12T09:00:00+03:00');
        $appt = $this->appt('2027-01-12T10:00:00+03:00');
        Sanctum::actingAs($this->reception);
        foreach (['checked_in', 'in_progress', 'completed'] as $s) {
            $this->patchJson("/api/v1/appointments/{$appt->id}/status", ['status' => $s])->assertStatus(409);
        }
        $this->patchJson("/api/v1/appointments/{$appt->id}/status", ['status' => 'confirmed'])->assertOk();
        $this->patchJson("/api/v1/appointments/{$appt->id}/status", ['status' => 'no_show'])->assertOk();
        $this->patchJson("/api/v1/appointments/{$appt->id}/status", ['status' => 'scheduled'])->assertOk();

        $done = $this->appt('2027-01-12T14:00:00+03:00', 'completed');
        $this->patchJson("/api/v1/appointments/{$done->id}/status", ['status' => 'scheduled'])->assertStatus(409);
    }

    public function test_full_flow_start_send_to_billing_syncs_appointment_and_locks_notes(): void
    {
        $this->freeze('2027-01-12T09:00:00+03:00');
        $appt = $this->appt('2027-01-12T10:00:00+03:00');
        $visit = $this->checkIn($appt);

        // Another dentist cannot start; assigned dentist can.
        Sanctum::actingAs($this->dentist2);
        $this->postJson("/api/v1/visits/{$visit->id}/start")->assertForbidden();
        Sanctum::actingAs($this->dentist);
        $this->postJson("/api/v1/visits/{$visit->id}/start")->assertOk()->assertJsonPath('data.status', 'with_doctor');
        $this->assertSame('in_progress', $appt->fresh()->status);
        $this->postJson("/api/v1/visits/{$visit->id}/start")->assertStatus(409);

        $this->putJson("/api/v1/visits/{$visit->id}", ['diagnosis' => 'Caries', 'treatment_notes' => 'Filled'])->assertOk();

        $this->postJson("/api/v1/visits/{$visit->id}/send-to-billing", ['confirm_empty' => true])
            ->assertOk()
            ->assertJsonPath('data.status', 'ready_for_billing');
        $this->assertSame('completed', $appt->fresh()->status);

        // Locked for dentist and receptionist, editable by admin with reason only.
        $this->putJson("/api/v1/visits/{$visit->id}", ['diagnosis' => 'x'])->assertStatus(409);
        Sanctum::actingAs($this->reception);
        $this->putJson("/api/v1/visits/{$visit->id}", ['diagnosis' => 'x'])->assertForbidden();
        Sanctum::actingAs($this->admin);
        $this->putJson("/api/v1/visits/{$visit->id}", ['diagnosis' => 'Corrected'])->assertStatus(422);
        $this->putJson("/api/v1/visits/{$visit->id}", ['diagnosis' => 'Corrected', 'edit_reason' => 'Typo fix'])->assertOk();
        $this->assertDatabaseHas('audit_logs', ['action' => 'visit_clinical_admin_edit', 'auditable_id' => $visit->id]);
        $this->assertGreaterThanOrEqual(3, AuditLog::where('action', 'visit_status_changed')->where('auditable_id', $visit->id)->count());
    }

    public function test_leave_and_undo_require_reasons_and_update_appointment(): void
    {
        $this->freeze('2027-01-12T09:00:00+03:00');
        $a1 = $this->appt('2027-01-12T10:00:00+03:00', 'confirmed');
        $v1 = $this->checkIn($a1);
        Sanctum::actingAs($this->reception);
        $this->postJson("/api/v1/visits/{$v1->id}/undo-check-in", [])->assertStatus(422);
        $this->postJson("/api/v1/visits/{$v1->id}/undo-check-in", ['reason' => 'Wrong patient'])->assertOk();
        $this->assertSame('confirmed', $a1->fresh()->status);
        $this->assertSame('cancelled', $v1->fresh()->status);

        // Re-checking in after undo creates a new visit and AppointmentResource points to it, not the cancelled one.
        $v1Again = $this->checkIn($a1);
        $this->assertNotSame($v1->id, $v1Again->id);
        $this->getJson("/api/v1/appointments/{$a1->id}")
            ->assertOk()
            ->assertJsonPath('data.visit_id', $v1Again->id)
            ->assertJsonPath('data.visit_status', 'waiting_for_doctor');

        $a2 = $this->appt('2027-01-12T11:00:00+03:00');
        $v2 = $this->checkIn($a2);
        $this->postJson("/api/v1/visits/{$v2->id}/leave", [])->assertStatus(422);
        $this->postJson("/api/v1/visits/{$v2->id}/leave", ['reason' => 'Could not wait'])->assertOk();
        $this->assertSame('cancelled', $a2->fresh()->status);
        $this->assertStringContainsString('Left before being seen', $a2->fresh()->notes);
        $this->postJson("/api/v1/appointments/{$a2->id}/check-in")->assertStatus(409);
        $this->postJson("/api/v1/visits/{$v2->id}/start")->assertStatus(409);
        Sanctum::actingAs($this->admin);
        $this->postJson("/api/v1/visits/{$v2->id}/start")->assertStatus(409);
    }

    public function test_walk_in_rules_overlap_allowed_lunch_time_off_and_no_dentist(): void
    {
        // Tuesday 2027-01-12 10:00 — open, on shift.
        $this->freeze('2027-01-12T10:00:00+03:00');
        $this->appt('2027-01-12T10:00:00+03:00', 'confirmed'); // busy dentist
        Sanctum::actingAs($this->reception);
        $payload = ['patient_id' => $this->patient->id, 'dentist_id' => $this->dentist->id, 'reason' => 'Pain'];
        $res = $this->postJson('/api/v1/visits/walk-in', $payload)->assertCreated();
        $res->assertJsonPath('data.source', 'walk_in')->assertJsonPath('data.status', 'waiting_for_doctor');
        $this->assertTrue((bool) Appointment::find($res->json('data.appointment_id'))->is_walk_in);

        // Lunch blocked
        $this->freeze('2027-01-12T13:15:00+03:00');
        $this->postJson('/api/v1/visits/walk-in', $payload)->assertStatus(422)->assertJsonPath('code', 'during_lunch_break');

        // Time off blocked
        $this->freeze('2027-01-12T15:00:00+03:00');
        DentistTimeOff::create([
            'user_id' => $this->dentist->id, 'starts_at' => '2027-01-12 14:00:00', 'ends_at' => '2027-01-12 17:00:00',
            'type' => 'leave', 'created_by' => $this->admin->id,
        ]);
        $this->postJson('/api/v1/visits/walk-in', $payload)->assertStatus(422)->assertJsonPath('code', 'on_time_off');

        // Clinic closed (Sunday) blocked, and not overridable.
        $this->freeze('2027-01-17T10:00:00+03:00');
        $this->postJson('/api/v1/visits/walk-in', $payload)->assertStatus(422)->assertJsonPath('code', 'outside_opening_hours');

        // Dentist cannot create walk-ins.
        Sanctum::actingAs($this->dentist);
        $this->postJson('/api/v1/visits/walk-in', $payload)->assertForbidden();
    }

    public function test_queue_order_and_role_scoping_and_waiting_minutes_in_utc(): void
    {
        $this->freeze('2027-01-12T09:00:00+03:00');
        $a1 = $this->appt('2027-01-12T09:00:00+03:00');
        $a2 = $this->appt('2027-01-12T09:30:00+03:00');
        $a3 = $this->appt('2027-01-12T10:00:00+03:00', 'scheduled', $this->dentist2);
        $v2 = $this->checkIn($a2);
        $this->freeze('2027-01-12T09:10:00+03:00');
        $v1 = $this->checkIn($a1);
        $this->checkIn($a3);
        $this->freeze('2027-01-12T09:40:00+03:00');

        Sanctum::actingAs($this->dentist);
        $q = $this->getJson('/api/v1/visits/queue?date=today')->assertOk();
        $this->assertSame([$v2->id, $v1->id], collect($q->json('data'))->pluck('id')->all());
        $this->assertSame(40, $q->json('data.0.waiting_minutes'));
        $this->assertCount(2, $q->json('data'));

        Sanctum::actingAs($this->reception);
        $all = $this->getJson('/api/v1/visits/queue?date=today')->assertOk();
        $this->assertCount(3, $all->json('data'));
        $this->assertSame(3, $all->json('meta.counts.waiting_for_doctor'));

        Sanctum::actingAs($this->accountant);
        $this->getJson('/api/v1/visits/queue')->assertForbidden();
    }

    public function test_waiting_minutes_correct_across_kampala_midnight(): void
    {
        $this->freeze('2027-01-12T09:00:00+03:00');
        $v = Visit::create([
            'patient_id' => $this->patient->id, 'dentist_id' => $this->dentist->id, 'status' => 'waiting_for_doctor',
            'source' => 'walk_in', 'visited_at' => CarbonImmutable::parse('2027-01-12T23:30:00+03:00')->utc(),
            'checked_in_at' => CarbonImmutable::parse('2027-01-12T23:30:00+03:00')->utc(),
        ]);
        $this->freeze('2027-01-13T00:30:00+03:00');
        $this->assertSame(60, (new \App\Http\Resources\VisitResource($v->fresh()))->resolve(request())['waiting_minutes']);
    }

    public function test_manual_visit_creation_blocked_except_admin_with_reason(): void
    {
        $this->freeze('2027-01-12T09:00:00+03:00');
        $body = ['visited_at' => now()->toIso8601String(), 'chief_complaint' => 'a', 'diagnosis' => 'b', 'treatment_notes' => 'c'];
        foreach ([$this->dentist, $this->reception] as $u) {
            Sanctum::actingAs($u);
            $this->postJson("/api/v1/patients/{$this->patient->id}/visits", $body)->assertStatus(409);
        }
        Sanctum::actingAs($this->admin);
        $this->postJson("/api/v1/patients/{$this->patient->id}/visits", $body)->assertStatus(422);
        $this->postJson("/api/v1/patients/{$this->patient->id}/visits", $body + ['reason' => 'Paper chart backfill'])
            ->assertCreated()->assertJsonPath('data.status', 'completed');
    }

    public function test_reassign_only_while_waiting_and_to_on_duty_dentist(): void
    {
        $this->freeze('2027-01-12T09:00:00+03:00');
        $visit = $this->checkIn($this->appt('2027-01-12T09:00:00+03:00'));
        Sanctum::actingAs($this->reception);
        $this->postJson("/api/v1/visits/{$visit->id}/reassign", ['dentist_id' => $this->dentist2->id])->assertOk()
            ->assertJsonPath('data.dentist_id', $this->dentist2->id);
        $this->assertDatabaseHas('audit_logs', ['action' => 'visit_reassigned', 'auditable_id' => $visit->id]);

        $offDuty = User::factory()->create(['role' => Role::Dentist, 'is_active' => true, 'schedule_mode' => 'weekly']);
        DentistShift::where('user_id', $offDuty->id)->delete(); // User::created seeds a default pattern
        $this->postJson("/api/v1/visits/{$visit->id}/reassign", ['dentist_id' => $offDuty->id])->assertStatus(422);

        Sanctum::actingAs($this->dentist2);
        $this->postJson("/api/v1/visits/{$visit->id}/start")->assertOk();
        Sanctum::actingAs($this->reception);
        $this->postJson("/api/v1/visits/{$visit->id}/reassign", ['dentist_id' => $this->dentist->id])->assertStatus(409);
    }

    public function test_end_of_day_command_closes_waiting_but_not_with_doctor(): void
    {
        $this->freeze('2027-01-12T09:00:00+03:00');
        $waiting = $this->checkIn($this->appt('2027-01-12T09:00:00+03:00'));
        $active = $this->checkIn($this->appt('2027-01-12T09:30:00+03:00'));
        Sanctum::actingAs($this->dentist);
        $this->postJson("/api/v1/visits/{$active->id}/start")->assertOk();

        $this->freeze('2027-01-12T17:15:00+03:00'); // before closing + 30
        Artisan::call('clinic:close-unseen-visits');
        $this->assertSame('waiting_for_doctor', $waiting->fresh()->status);

        $this->freeze('2027-01-12T17:31:00+03:00');
        Artisan::call('clinic:close-unseen-visits');
        $this->assertSame('left_without_being_seen', $waiting->fresh()->status);
        $this->assertSame('Not seen by closing time', $waiting->fresh()->status_reason);
        $this->assertSame('cancelled', $waiting->fresh()->appointment->status);
        $this->assertSame('with_doctor', $active->fresh()->status);
    }

    public function test_migration_backfill_counts(): void
    {
        $this->freeze('2027-01-12T09:00:00+03:00');
        $old = DB::table('visits')->insertGetId([
            'patient_id' => $this->patient->id, 'dentist_id' => $this->dentist->id, 'visited_at' => '2027-01-01 07:00:00',
            'chief_complaint' => 'old', 'diagnosis' => 'd', 'treatment_notes' => 'n', 'status' => 'waiting_for_doctor',
            'created_at' => now(), 'updated_at' => now(),
        ]);
        DB::table('visits')->where('id', $old)->update(['checked_in_at' => null]);
        $ci = $this->appt('2027-01-12T10:00:00+03:00', 'checked_in');
        $ip = $this->appt('2027-01-12T11:00:00+03:00', 'in_progress');
        $done = $this->appt('2027-01-12T12:00:00+03:00', 'completed');

        $migration = require database_path('migrations/2026_12_18_000200_add_visit_spine_columns.php');
        $migration->up();
        $migration->up(); // idempotent

        $this->assertSame('completed', DB::table('visits')->where('id', $old)->value('status'));
        $this->assertSame('walk_in', DB::table('visits')->where('id', $old)->value('source'));
        $this->assertSame('waiting_for_doctor', Visit::where('appointment_id', $ci->id)->value('status'));
        $this->assertSame('with_doctor', Visit::where('appointment_id', $ip->id)->value('status'));
        $this->assertSame(0, Visit::where('appointment_id', $done->id)->count());
        $this->assertSame(1, Visit::where('appointment_id', $ci->id)->count());
    }

    public function test_walk_in_point_in_time_boundaries_and_capped_end_times(): void
    {
        // Give dentist2 an earlier shift ending at 15:00 on Tuesday 2027-01-12.
        DentistShift::where('user_id', $this->dentist2->id)->where('weekday', 2)->update(['end_time' => '15:00']);
        // Give dentist1 a shift past clinic closing (to prove closing time still wins).
        DentistShift::where('user_id', $this->dentist->id)->where('weekday', 2)->update(['end_time' => '18:00']);

        Setting::updateOrCreate(['key' => 'default_appointment_minutes'], ['value' => '30']);
        Setting::updateOrCreate(['key' => 'lunch_break_enabled'], ['value' => '1']);
        Setting::updateOrCreate(['key' => 'lunch_break_start'], ['value' => '13:00']);
        Setting::updateOrCreate(['key' => 'lunch_break_end'], ['value' => '14:00']);
        Setting::updateOrCreate(['key' => 'walk_in_cutoff_minutes'], ['value' => '0']);

        Sanctum::actingAs($this->reception);

        // 16:45 -> accepted, ends_at capped at 17:00
        $this->freeze('2027-01-12T16:45:00+03:00');
        $r1 = $this->postJson('/api/v1/visits/walk-in', ['patient_id' => $this->patient->id, 'dentist_id' => $this->dentist->id, 'reason' => 'Late walk-in'])->assertCreated();
        $a1 = Appointment::findOrFail($r1->json('data.appointment_id'));
        $this->assertSame('2027-01-12 16:45:00', $a1->starts_at->toDateTimeString());
        $this->assertSame('2027-01-12 17:00:00', $a1->ends_at->toDateTimeString());

        // 16:59 -> accepted, ends_at capped at 17:00
        $this->freeze('2027-01-12T16:59:00+03:00');
        $r2 = $this->postJson('/api/v1/visits/walk-in', ['patient_id' => $this->patient->id, 'dentist_id' => $this->dentist->id, 'reason' => 'Last minute'])->assertCreated();
        $a2 = Appointment::findOrFail($r2->json('data.appointment_id'));
        $this->assertSame('2027-01-12 16:59:00', $a2->starts_at->toDateTimeString());
        $this->assertSame('2027-01-12 17:00:00', $a2->ends_at->toDateTimeString());

        // 17:00 and 17:01 -> rejected (outside_opening_hours) even though dentist shift runs to 18:00
        foreach (['2027-01-12T17:00:00+03:00', '2027-01-12T17:01:00+03:00'] as $ts) {
            $this->freeze($ts);
            $this->postJson('/api/v1/visits/walk-in', ['patient_id' => $this->patient->id, 'dentist_id' => $this->dentist->id])
                ->assertStatus(422)
                ->assertJsonPath('code', 'outside_opening_hours');
        }

        // 12:55 -> accepted, ends_at capped at 13:00 (lunch start)
        $this->freeze('2027-01-12T12:55:00+03:00');
        $r3 = $this->postJson('/api/v1/visits/walk-in', ['patient_id' => $this->patient->id, 'dentist_id' => $this->dentist->id, 'reason' => 'Before lunch'])->assertCreated();
        $a3 = Appointment::findOrFail($r3->json('data.appointment_id'));
        $this->assertSame('2027-01-12 12:55:00', $a3->starts_at->toDateTimeString());
        $this->assertSame('2027-01-12 13:00:00', $a3->ends_at->toDateTimeString());

        // 13:00 and 13:30 -> rejected (during_lunch_break)
        foreach (['2027-01-12T13:00:00+03:00', '2027-01-12T13:30:00+03:00'] as $ts) {
            $this->freeze($ts);
            $this->postJson('/api/v1/visits/walk-in', ['patient_id' => $this->patient->id, 'dentist_id' => $this->dentist->id])
                ->assertStatus(422)
                ->assertJsonPath('code', 'during_lunch_break');
        }

        // 14:45 with dentist2 shift ending 15:00 -> accepted, ends_at capped at 15:00
        $this->freeze('2027-01-12T14:45:00+03:00');
        $r4 = $this->postJson('/api/v1/visits/walk-in', ['patient_id' => $this->patient->id, 'dentist_id' => $this->dentist2->id, 'reason' => 'End of shift'])->assertCreated();
        $a4 = Appointment::findOrFail($r4->json('data.appointment_id'));
        $this->assertSame('2027-01-12 14:45:00', $a4->starts_at->toDateTimeString());
        $this->assertSame('2027-01-12 15:00:00', $a4->ends_at->toDateTimeString());

        // 15:00 -> dentist2 off shift (rejected) while dentist1 still accepted
        $this->freeze('2027-01-12T15:00:00+03:00');
        $this->postJson('/api/v1/visits/walk-in', ['patient_id' => $this->patient->id, 'dentist_id' => $this->dentist2->id])
            ->assertStatus(422)
            ->assertJsonPath('code', 'outside_shift');
    }

    public function test_walk_in_cutoff_setting_and_queue_dashboard_agreement(): void
    {
        DentistShift::where('user_id', $this->dentist2->id)->where('weekday', 2)->update(['end_time' => '15:00']);
        DentistShift::where('user_id', $this->dentist->id)->where('weekday', 2)->update(['end_time' => '18:00']);
        Setting::updateOrCreate(['key' => 'lunch_break_enabled'], ['value' => '1']);
        Setting::updateOrCreate(['key' => 'lunch_break_start'], ['value' => '13:00']);
        Setting::updateOrCreate(['key' => 'lunch_break_end'], ['value' => '14:00']);

        // Only Admin can change walk_in_cutoff_minutes; validated 0..60
        Sanctum::actingAs($this->reception);
        $this->putJson('/api/v1/settings', ['walk_in_cutoff_minutes' => 10])->assertForbidden();
        Sanctum::actingAs($this->admin);
        $this->putJson('/api/v1/settings', ['walk_in_cutoff_minutes' => 61])->assertStatus(422);
        $this->putJson('/api/v1/settings', ['walk_in_cutoff_minutes' => 10])
            ->assertOk()
            ->assertJsonPath('data.walk_in_cutoff_minutes', 10);

        Sanctum::actingAs($this->reception);

        // 16:50 (10 min before 17:00) -> accepted; 16:51 (9 min left) -> rejected by cutoff
        $this->freeze('2027-01-12T16:50:00+03:00');
        $this->postJson('/api/v1/visits/walk-in', ['patient_id' => $this->patient->id, 'dentist_id' => $this->dentist->id])->assertCreated();

        $this->freeze('2027-01-12T16:51:00+03:00');
        $this->postJson('/api/v1/visits/walk-in', ['patient_id' => $this->patient->id, 'dentist_id' => $this->dentist->id])
            ->assertStatus(422)
            ->assertJsonPath('code', 'walk_in_cutoff');

        // 12:55 (5 min before lunch) -> rejected by cutoff; queue still lists on-duty dentists with walk_in_allowed=false
        $this->freeze('2027-01-12T12:55:00+03:00');
        $this->postJson('/api/v1/visits/walk-in', ['patient_id' => $this->patient->id, 'dentist_id' => $this->dentist->id])
            ->assertStatus(422)
            ->assertJsonPath('code', 'walk_in_cutoff');

        $queueAt1255 = $this->getJson('/api/v1/visits/queue?date=today')->assertOk();
        $this->assertNull($queueAt1255->json('meta.clinic_status_message'));
        $this->assertFalse($queueAt1255->json('meta.on_duty_dentists.0.walk_in_allowed'));
        $this->assertSame(5, $queueAt1255->json('meta.on_duty_dentists.0.minutes_remaining'));
        $this->assertSame('lunch', $queueAt1255->json('meta.on_duty_dentists.0.boundary_label'));

        // 14:55 (5 min before dentist2 shift end 15:00) -> dentist2 rejected by cutoff, dentist1 accepted
        $this->freeze('2027-01-12T14:55:00+03:00');
        $this->postJson('/api/v1/visits/walk-in', ['patient_id' => $this->patient->id, 'dentist_id' => $this->dentist2->id])
            ->assertStatus(422)
            ->assertJsonPath('code', 'walk_in_cutoff');
        $this->postJson('/api/v1/visits/walk-in', ['patient_id' => $this->patient->id, 'dentist_id' => $this->dentist->id])
            ->assertCreated();

        // Queue on_duty_dentists and dashboard on-duty-today MUST agree at every boundary
        foreach (['2027-01-12T12:45:00+03:00', '2027-01-12T12:55:00+03:00', '2027-01-12T13:30:00+03:00', '2027-01-12T14:55:00+03:00', '2027-01-12T15:00:00+03:00', '2027-01-12T16:59:00+03:00', '2027-01-12T17:00:00+03:00'] as $ts) {
            $this->freeze($ts);
            $queueIds = collect($this->getJson('/api/v1/visits/queue?date=today')->assertOk()->json('meta.on_duty_dentists'))
                ->pluck('id')->sort()->values()->all();
            $dashIds = collect($this->getJson('/api/v1/schedules/on-duty-today')->assertOk()->json('data'))
                ->where('status', 'on_duty_now')
                ->pluck('dentist_id')->sort()->values()->all();
            $this->assertSame($dashIds, $queueIds, "Queue and dashboard disagreed at {$ts}");
        }

        // Reassign uses point-in-time rule: allowed at 16:55, blocked at 17:00 and 13:30
        $this->freeze('2027-01-12T09:00:00+03:00');
        $visit = $this->checkIn($this->appt('2027-01-12T09:00:00+03:00', 'scheduled', $this->dentist2));
        $this->freeze('2027-01-12T16:55:00+03:00');
        $this->postJson("/api/v1/visits/{$visit->id}/reassign", ['dentist_id' => $this->dentist->id])->assertOk();
        $this->freeze('2027-01-12T17:00:00+03:00');
        $this->postJson("/api/v1/visits/{$visit->id}/reassign", ['dentist_id' => $this->dentist->id])
            ->assertStatus(422)->assertJsonPath('code', 'outside_opening_hours');
        $this->freeze('2027-01-12T13:30:00+03:00');
        $this->postJson("/api/v1/visits/{$visit->id}/reassign", ['dentist_id' => $this->dentist->id])
            ->assertStatus(422)->assertJsonPath('code', 'during_lunch_break');
    }
}
