<?php

namespace Tests\Feature;

use App\Enums\Role;
use App\Models\Appointment;
use App\Models\AuditLog;
use App\Models\BookingRequest;
use App\Models\DentistShift;
use App\Models\DentistTimeOff;
use App\Models\Patient;
use App\Models\RosterEntry;
use App\Models\Service;
use App\Models\Setting;
use App\Models\ShiftTemplate;
use App\Models\User;
use Carbon\CarbonImmutable;
use Database\Seeders\WebsiteContentSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class DentistSchedulesTest extends TestCase
{
    use RefreshDatabase;

    private User $admin;
    private User $receptionist;
    private User $dentistA;
    private User $dentistB;
    private User $accountant;
    private Patient $patient;
    private Service $service;

    protected function setUp(): void
    {
        parent::setUp();

        // Anchor to Sunday 2027-01-10 10:00 Kampala so Mon 2027-01-11 .. Sat 2027-01-16 are in the future.
        $this->travelTo(CarbonImmutable::parse('2027-01-10T10:00:00+03:00'));

        $this->seed(WebsiteContentSeeder::class);

        $this->admin = User::factory()->create(['role' => Role::Admin, 'is_active' => true]);
        $this->receptionist = User::factory()->create(['role' => Role::Receptionist, 'is_active' => true]);
        $this->accountant = User::factory()->create(['role' => Role::Accountant, 'is_active' => true]);
        $this->dentistA = User::factory()->create([
            'name' => 'Dr. Okello Denis',
            'role' => Role::Dentist,
            'schedule_mode' => 'weekly',
            'is_active' => true,
        ]);
        $this->dentistB = User::factory()->create([
            'name' => 'Dr. Namono Grace',
            'role' => Role::Dentist,
            'schedule_mode' => 'weekly',
            'is_active' => true,
        ]);

        $this->patient = Patient::create([
            'patient_number' => 'TD-000501',
            'first_name' => 'Sarah',
            'last_name' => 'Kato',
            'date_of_birth' => '1990-05-12',
            'gender' => 'female',
            'phone' => '+256772111222',
            'registered_by' => $this->admin->id,
        ]);

        $this->service = Service::create([
            'code' => 'CONS-1',
            'name' => 'Consultation',
            'category' => 'Consultation',
            'default_price' => 30000,
        ]);
    }

    private function setWeeklyShifts(User $dentist, array $shifts): void
    {
        $dentist->update(['schedule_mode' => 'weekly']);
        $dentist->dentistShifts()->delete();
        foreach ($shifts as [$weekday, $start, $end]) {
            DentistShift::create([
                'user_id' => $dentist->id,
                'weekday' => $weekday,
                'start_time' => $start,
                'end_time' => $end,
            ]);
        }
    }

    public function test_shift_boundaries_and_spanning_past_shift_end(): void
    {
        // Monday 2027-01-11: Dr. Okello works 08:00 - 12:00
        $this->setWeeklyShifts($this->dentistA, [[1, '08:00', '12:00']]);
        Sanctum::actingAs($this->receptionist);

        // Exactly at shift start (08:00 - 08:30) -> allowed
        $this->postJson('/api/v1/appointments', [
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentistA->id,
            'starts_at' => '2027-01-11T08:00:00+03:00',
            'ends_at' => '2027-01-11T08:30:00+03:00',
            'reason' => 'Boundary start check',
        ])->assertCreated();

        // Exactly at shift end (11:30 - 12:00) -> allowed
        $this->postJson('/api/v1/appointments', [
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentistA->id,
            'starts_at' => '2027-01-11T11:30:00+03:00',
            'ends_at' => '2027-01-11T12:00:00+03:00',
            'reason' => 'Boundary end check',
        ])->assertCreated();

        // Spans past shift end (11:45 - 12:15) -> blocked with outside_shift
        $this->postJson('/api/v1/appointments', [
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentistA->id,
            'starts_at' => '2027-01-11T11:45:00+03:00',
            'ends_at' => '2027-01-11T12:15:00+03:00',
            'reason' => 'Spans past end',
        ])->assertUnprocessable()
            ->assertJsonPath('code', 'outside_shift')
            ->assertJsonFragment(['message' => 'Dr. Okello Denis does not work at this time. Their shift on Monday is 08:00 to 12:00.']);
    }

    public function test_two_shifts_in_one_day_with_break_between(): void
    {
        // Monday 2027-01-11: 08:00-11:00 and 12:00-13:00 (dentist break 11:00-12:00)
        $this->setWeeklyShifts($this->dentistA, [
            [1, '08:00', '11:00'],
            [1, '12:00', '13:00'],
        ]);
        Sanctum::actingAs($this->receptionist);

        // Inside first shift -> allowed
        $this->postJson('/api/v1/appointments', [
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentistA->id,
            'starts_at' => '2027-01-11T10:30:00+03:00',
            'ends_at' => '2027-01-11T11:00:00+03:00',
            'reason' => 'First shift slot',
        ])->assertCreated();

        // Inside dentist break (11:15 - 11:45) -> blocked
        $this->postJson('/api/v1/appointments', [
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentistA->id,
            'starts_at' => '2027-01-11T11:15:00+03:00',
            'ends_at' => '2027-01-11T11:45:00+03:00',
            'reason' => 'Break slot',
        ])->assertUnprocessable()->assertJsonPath('code', 'outside_shift');

        // Spanning across dentist break (10:45 - 12:15) -> blocked
        $this->postJson('/api/v1/appointments', [
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentistA->id,
            'starts_at' => '2027-01-11T10:45:00+03:00',
            'ends_at' => '2027-01-11T12:15:00+03:00',
            'reason' => 'Spans break',
        ])->assertUnprocessable()->assertJsonPath('code', 'outside_shift');

        // Inside second shift -> allowed
        $this->postJson('/api/v1/appointments', [
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentistA->id,
            'starts_at' => '2027-01-11T12:00:00+03:00',
            'ends_at' => '2027-01-11T12:30:00+03:00',
            'reason' => 'Second shift slot',
        ])->assertCreated();
    }

    public function test_time_off_overrides_shift_for_full_and_partial_day(): void
    {
        $this->setWeeklyShifts($this->dentistA, [
            [1, '08:00', '17:00'],
            [2, '08:00', '17:00'],
        ]);

        // Full-day leave on Monday 2027-01-11
        DentistTimeOff::create([
            'user_id' => $this->dentistA->id,
            'starts_at' => '2027-01-11 00:00:00',
            'ends_at' => '2027-01-11 23:59:59',
            'type' => 'leave',
            'note' => 'Annual leave',
            'created_by' => $this->admin->id,
        ]);

        // Partial-day sick leave on Tuesday 2027-01-12 from 10:00 to 13:00
        DentistTimeOff::create([
            'user_id' => $this->dentistA->id,
            'starts_at' => '2027-01-12 10:00:00',
            'ends_at' => '2027-01-12 13:00:00',
            'type' => 'sick',
            'note' => 'Medical appointment',
            'created_by' => $this->admin->id,
        ]);

        Sanctum::actingAs($this->receptionist);

        // Full-day leave -> blocked with on_time_off
        $this->postJson('/api/v1/appointments', [
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentistA->id,
            'starts_at' => '2027-01-11T09:00:00+03:00',
            'ends_at' => '2027-01-11T09:30:00+03:00',
            'reason' => 'Checkup',
        ])->assertUnprocessable()->assertJsonPath('code', 'on_time_off');

        // Partial-day: before time off (09:00 - 09:30) -> allowed
        $this->postJson('/api/v1/appointments', [
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentistA->id,
            'starts_at' => '2027-01-12T09:00:00+03:00',
            'ends_at' => '2027-01-12T09:30:00+03:00',
            'reason' => 'Before partial leave',
        ])->assertCreated();

        // Partial-day: touching time off (09:45 - 10:15) -> blocked
        $this->postJson('/api/v1/appointments', [
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentistA->id,
            'starts_at' => '2027-01-12T09:45:00+03:00',
            'ends_at' => '2027-01-12T10:15:00+03:00',
            'reason' => 'Overlaps partial leave',
        ])->assertUnprocessable()->assertJsonPath('code', 'on_time_off');

        // Partial-day: after time off (14:00 - 14:30) -> allowed
        $this->postJson('/api/v1/appointments', [
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentistA->id,
            'starts_at' => '2027-01-12T14:00:00+03:00',
            'ends_at' => '2027-01-12T14:30:00+03:00',
            'reason' => 'After partial leave',
        ])->assertCreated();
    }

    public function test_roster_mode_and_copy_previous_week(): void
    {
        $this->dentistA->update(['schedule_mode' => 'roster']);
        $morning = ShiftTemplate::where('name', 'Morning')->firstOrFail();

        Sanctum::actingAs($this->receptionist);

        // No roster entry on Monday 2027-01-11 -> off -> blocked
        $this->postJson('/api/v1/appointments', [
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentistA->id,
            'starts_at' => '2027-01-11T09:00:00+03:00',
            'ends_at' => '2027-01-11T09:30:00+03:00',
            'reason' => 'Unrostered',
        ])->assertUnprocessable()->assertJsonPath('code', 'outside_shift');

        // Assign Morning template (08:00-13:00) on Monday 2027-01-11
        $this->putJson('/api/v1/schedules/roster', [
            'user_id' => $this->dentistA->id,
            'date' => '2027-01-11',
            'mode' => 'template',
            'shift_template_id' => $morning->id,
        ])->assertOk();

        // Morning allowed
        $this->postJson('/api/v1/appointments', [
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentistA->id,
            'starts_at' => '2027-01-11T09:00:00+03:00',
            'ends_at' => '2027-01-11T09:30:00+03:00',
            'reason' => 'Rostered morning',
        ])->assertCreated();

        // Afternoon blocked
        $this->postJson('/api/v1/appointments', [
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentistA->id,
            'starts_at' => '2027-01-11T14:00:00+03:00',
            'ends_at' => '2027-01-11T14:30:00+03:00',
            'reason' => 'Outside roster',
        ])->assertUnprocessable()->assertJsonPath('code', 'outside_shift');

        // Copy previous week into 2027-01-18
        $this->postJson('/api/v1/schedules/roster/copy-previous-week', [
            'week_start' => '2027-01-18',
        ])->assertOk();

        $this->assertDatabaseHas('roster_entries', [
            'user_id' => $this->dentistA->id,
            'date' => '2027-01-18',
            'shift_template_id' => $morning->id,
        ]);
    }

    public function test_any_dentist_public_availability_union_and_on_duty_dropdown_filtering(): void
    {
        // Monday 2027-01-11:
        // Dentist A works 08:00 - 11:00
        // Dentist B works 14:00 - 17:00
        $this->setWeeklyShifts($this->dentistA, [[1, '08:00', '11:00']]);
        $this->setWeeklyShifts($this->dentistB, [[1, '14:00', '17:00']]);

        // Public "Any dentist" availability should be the union: 08:00..10:30 AND 14:00..16:30, NOT 11:30
        $slots = $this->getJson('/api/v1/public/availability?service_id='.$this->service->id.'&date=2027-01-11')
            ->assertOk()
            ->json('slots');

        $this->assertContains('2027-01-11T08:00:00+03:00', $slots);
        $this->assertContains('2027-01-11T10:30:00+03:00', $slots);
        $this->assertNotContains('2027-01-11T11:30:00+03:00', $slots);
        $this->assertContains('2027-01-11T14:00:00+03:00', $slots);
        $this->assertContains('2027-01-11T16:30:00+03:00', $slots);

        // Staff on-duty dropdown filtering
        Sanctum::actingAs($this->receptionist);
        $morningOnDuty = $this->getJson('/api/v1/schedules/on-duty?starts_at=2027-01-11T09:00:00%2B03:00&ends_at=2027-01-11T09:30:00%2B03:00')
            ->assertOk()
            ->json('data');
        $this->assertSame([$this->dentistA->id], array_column($morningOnDuty, 'id'));

        $gapOnDuty = $this->getJson('/api/v1/schedules/on-duty?starts_at=2027-01-11T11:30:00%2B03:00&ends_at=2027-01-11T12:00:00%2B03:00')
            ->assertOk()
            ->json('data');
        $this->assertSame([], $gapOnDuty);

        $afternoonOnDuty = $this->getJson('/api/v1/schedules/on-duty?starts_at=2027-01-11T15:00:00%2B03:00&ends_at=2027-01-11T15:30:00%2B03:00')
            ->assertOk()
            ->json('data');
        $this->assertSame([$this->dentistB->id], array_column($afternoonOnDuty, 'id'));
    }

    public function test_admin_override_with_reason_and_audit_log_and_receptionist_override_setting(): void
    {
        $this->setWeeklyShifts($this->dentistA, [[1, '08:00', '13:00']]);

        // Receptionist override blocked by default (allow_receptionist_override = false)
        Sanctum::actingAs($this->receptionist);
        $this->postJson('/api/v1/appointments', [
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentistA->id,
            'starts_at' => '2027-01-11T15:00:00+03:00',
            'ends_at' => '2027-01-11T15:30:00+03:00',
            'reason' => 'Emergency pain',
            'override_shift' => true,
            'override_reason' => 'Patient in severe pain',
        ])->assertUnprocessable()->assertJsonPath('code', 'outside_shift');

        // Admin override without reason -> blocked
        Sanctum::actingAs($this->admin);
        $this->postJson('/api/v1/appointments', [
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentistA->id,
            'starts_at' => '2027-01-11T15:00:00+03:00',
            'ends_at' => '2027-01-11T15:30:00+03:00',
            'reason' => 'Emergency pain',
            'override_shift' => true,
            'override_reason' => '',
        ])->assertUnprocessable()->assertJsonPath('code', 'override_reason_required');

        // Admin override WITH reason -> created, stored on appointment & logged in audit_logs
        $created = $this->postJson('/api/v1/appointments', [
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentistA->id,
            'starts_at' => '2027-01-11T15:00:00+03:00',
            'ends_at' => '2027-01-11T15:30:00+03:00',
            'reason' => 'Emergency pain',
            'override_shift' => true,
            'override_reason' => 'Approved emergency extraction',
        ])->assertCreated();

        $apptId = $created->json('data.id');
        $this->assertDatabaseHas('appointments', [
            'id' => $apptId,
            'override_reason' => 'Approved emergency extraction',
            'overridden_by' => $this->admin->id,
        ]);
        $this->assertDatabaseHas('audit_logs', [
            'action' => 'schedule_override',
            'auditable_type' => 'Appointment',
            'auditable_id' => $apptId,
            'user_id' => $this->admin->id,
        ]);

        // Enable allow_receptionist_override -> Receptionist can now override with reason
        Setting::updateOrCreate(['key' => 'allow_receptionist_override'], ['value' => '1']);
        Sanctum::actingAs($this->receptionist);
        $this->postJson('/api/v1/appointments', [
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentistA->id,
            'starts_at' => '2027-01-11T16:00:00+03:00',
            'ends_at' => '2027-01-11T16:30:00+03:00',
            'reason' => 'Urgent follow-up',
            'override_shift' => true,
            'override_reason' => 'Approved by lead dentist over phone',
        ])->assertCreated()
            ->assertJsonPath('data.override_reason', 'Approved by lead dentist over phone');
    }

    public function test_warning_list_for_existing_appointments_after_schedule_change_without_cancelling(): void
    {
        $this->setWeeklyShifts($this->dentistA, [[1, '08:00', '17:00']]);
        $appt = Appointment::create([
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentistA->id,
            'starts_at' => '2027-01-11 15:00:00',
            'ends_at' => '2027-01-11 15:30:00',
            'status' => 'scheduled',
            'reason' => 'Filling',
            'created_by' => $this->admin->id,
        ]);

        // Shorten Monday shift to 08:00 - 13:00 -> warning lists $appt, appointment remains 'scheduled'
        Sanctum::actingAs($this->admin);
        $res = $this->putJson("/api/v1/schedules/dentists/{$this->dentistA->id}/weekly", [
            'shifts' => [
                ['weekday' => 1, 'start_time' => '08:00', 'end_time' => '13:00'],
            ],
        ])->assertOk();

        $affectedIds = array_column($res->json('affected_appointments'), 'id');
        $this->assertContains($appt->id, $affectedIds);
        $this->assertSame('scheduled', $appt->fresh()->status);

        // Add time off covering a morning appointment -> also warns without cancelling
        $morningAppt = Appointment::create([
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentistA->id,
            'starts_at' => '2027-01-11 09:00:00',
            'ends_at' => '2027-01-11 09:30:00',
            'status' => 'confirmed',
            'reason' => 'Cleaning',
            'created_by' => $this->admin->id,
        ]);

        $offRes = $this->postJson('/api/v1/schedules/time-off', [
            'user_id' => $this->dentistA->id,
            'starts_at' => '2027-01-11T08:00:00+03:00',
            'ends_at' => '2027-01-11T12:00:00+03:00',
            'type' => 'leave',
            'note' => 'Morning leave',
        ])->assertCreated();

        $this->assertContains($morningAppt->id, array_column($offRes->json('affected_appointments'), 'id'));
        $this->assertSame('confirmed', $morningAppt->fresh()->status);
    }

    public function test_timezone_handling_in_africa_kampala(): void
    {
        // Monday 2027-01-11: 08:00-13:00 Kampala (UTC+03:00 = 05:00Z-10:00Z)
        $this->setWeeklyShifts($this->dentistA, [[1, '08:00', '13:00']]);
        Sanctum::actingAs($this->receptionist);

        // 05:00Z - 05:30Z == 08:00 - 08:30 Kampala -> allowed
        $this->postJson('/api/v1/appointments', [
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentistA->id,
            'starts_at' => '2027-01-11T05:00:00Z',
            'ends_at' => '2027-01-11T05:30:00Z',
            'reason' => 'UTC converted to Kampala 08:00',
        ])->assertCreated()
            ->assertJsonPath('data.starts_at', '2027-01-11T08:00:00+03:00');

        // 11:00Z - 11:30Z == 14:00 - 14:30 Kampala -> outside 08:00-13:00 shift -> blocked
        $this->postJson('/api/v1/appointments', [
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentistA->id,
            'starts_at' => '2027-01-11T11:00:00Z',
            'ends_at' => '2027-01-11T11:30:00Z',
            'reason' => 'UTC converted to Kampala 14:00',
        ])->assertUnprocessable()->assertJsonPath('code', 'outside_shift');
    }

    public function test_permissions_per_role(): void
    {
        // Accountant: 403 on all schedule & shift template endpoints
        Sanctum::actingAs($this->accountant);
        $this->getJson('/api/v1/schedules/dentists')->assertForbidden();
        $this->getJson('/api/v1/schedules/roster?from=2027-01-11&to=2027-01-17')->assertForbidden();
        $this->getJson('/api/v1/schedules/time-off')->assertForbidden();
        $this->getJson('/api/v1/shift-templates')->assertForbidden();

        // Dentist: views own schedule only, 403 on all edits
        Sanctum::actingAs($this->dentistA);
        $ownList = $this->getJson('/api/v1/schedules/dentists')->assertOk()->json('data');
        $this->assertSame([$this->dentistA->id], array_column($ownList, 'id'));
        $this->putJson("/api/v1/schedules/dentists/{$this->dentistA->id}/weekly", ['shifts' => []])->assertForbidden();
        $this->putJson('/api/v1/schedules/roster', [
            'user_id' => $this->dentistA->id, 'date' => '2027-01-11', 'mode' => 'full_day',
        ])->assertForbidden();
        $this->postJson('/api/v1/schedules/time-off', [
            'user_id' => $this->dentistA->id,
            'starts_at' => '2027-01-11T08:00:00+03:00',
            'ends_at' => '2027-01-11T12:00:00+03:00',
            'type' => 'leave',
        ])->assertForbidden();

        // Receptionist: views all, edits roster & time off, 403 on weekly patterns & shift templates
        Sanctum::actingAs($this->receptionist);
        $allList = $this->getJson('/api/v1/schedules/dentists')->assertOk()->json('data');
        $this->assertCount(2, $allList);
        $this->putJson("/api/v1/schedules/dentists/{$this->dentistA->id}/weekly", ['shifts' => []])->assertForbidden();
        $this->postJson('/api/v1/shift-templates', [
            'name' => 'Evening', 'start_time' => '17:00', 'end_time' => '20:00',
        ])->assertForbidden();
        $this->putJson('/api/v1/schedules/roster', [
            'user_id' => $this->dentistA->id, 'date' => '2027-01-11', 'mode' => 'full_day',
        ])->assertOk();
        $this->postJson('/api/v1/schedules/time-off', [
            'user_id' => $this->dentistA->id,
            'starts_at' => '2027-01-13T08:00:00+03:00',
            'ends_at' => '2027-01-13T12:00:00+03:00',
            'type' => 'leave',
        ])->assertCreated();

        // Admin: full access including shift templates & weekly patterns
        Sanctum::actingAs($this->admin);
        $this->postJson('/api/v1/shift-templates', [
            'name' => 'Midday', 'start_time' => '11:00', 'end_time' => '15:00',
        ])->assertCreated();
        $this->putJson("/api/v1/schedules/dentists/{$this->dentistA->id}/weekly", [
            'shifts' => [['weekday' => 1, 'start_time' => '08:00', 'end_time' => '13:00']],
        ])->assertOk();
    }

    public function test_booking_request_confirmation_rechecks_shifts_and_override_rules(): void
    {
        $this->setWeeklyShifts($this->dentistA, [[1, '08:00', '13:00']]);
        $booking = BookingRequest::factory()->create([
            'service_id' => $this->service->id,
            'preferred_dentist_id' => $this->dentistA->id,
            'preferred_starts_at' => '2027-01-11 15:00:00',
            'status' => 'new',
        ]);

        // Receptionist confirming outside shift -> blocked
        Sanctum::actingAs($this->receptionist);
        $this->postJson("/api/v1/booking-requests/{$booking->id}/confirm", [
            'dentist_id' => $this->dentistA->id,
            'starts_at' => '2027-01-11T15:00:00+03:00',
            'patient_id' => $this->patient->id,
        ])->assertUnprocessable()->assertJsonPath('code', 'outside_shift');

        // Admin confirming outside shift WITH override_reason -> succeeds and audits override
        Sanctum::actingAs($this->admin);
        $this->postJson("/api/v1/booking-requests/{$booking->id}/confirm", [
            'dentist_id' => $this->dentistA->id,
            'starts_at' => '2027-01-11T15:00:00+03:00',
            'patient_id' => $this->patient->id,
            'override_shift' => true,
            'override_reason' => 'VIP booking approved',
        ])->assertOk();

        $this->assertDatabaseHas('appointments', [
            'dentist_id' => $this->dentistA->id,
            'override_reason' => 'VIP booking approved',
            'overridden_by' => $this->admin->id,
        ]);
    }

    public function test_lunch_break_boundaries_overlaps_settings_and_saturday(): void
    {
        // Mon 08:00-17:00, Sat 09:00-13:00 (default lunch 13:00-14:00)
        $this->setWeeklyShifts($this->dentistA, [
            [1, '08:00', '17:00'],
            [6, '09:00', '13:00'],
        ]);
        Sanctum::actingAs($this->receptionist);

        // Ending exactly at 13:00 (12:30-13:00) -> allowed
        $this->postJson('/api/v1/appointments', [
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentistA->id,
            'starts_at' => '2027-01-11T12:30:00+03:00',
            'ends_at' => '2027-01-11T13:00:00+03:00',
            'reason' => 'Ends at lunch start',
        ])->assertCreated();

        // Starting exactly at 14:00 (14:00-14:30) -> allowed
        $this->postJson('/api/v1/appointments', [
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentistA->id,
            'starts_at' => '2027-01-11T14:00:00+03:00',
            'ends_at' => '2027-01-11T14:30:00+03:00',
            'reason' => 'Starts at lunch end',
        ])->assertCreated();

        // 12:30-13:30 overlaps lunch -> blocked with during_lunch_break
        $this->postJson('/api/v1/appointments', [
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentistA->id,
            'starts_at' => '2027-01-11T12:30:00+03:00',
            'ends_at' => '2027-01-11T13:30:00+03:00',
            'reason' => 'Overlaps start of lunch',
        ])->assertUnprocessable()
            ->assertJsonPath('code', 'during_lunch_break')
            ->assertJsonFragment(['message' => 'The clinic is closed for lunch from 13:00 to 14:00. Please choose another time.']);

        // 13:30-14:30 overlaps lunch -> blocked
        $this->postJson('/api/v1/appointments', [
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentistA->id,
            'starts_at' => '2027-01-11T13:30:00+03:00',
            'ends_at' => '2027-01-11T14:30:00+03:00',
            'reason' => 'Overlaps end of lunch',
        ])->assertUnprocessable()->assertJsonPath('code', 'during_lunch_break');

        // Spanning whole lunch (12:30-14:30) -> blocked
        $this->postJson('/api/v1/appointments', [
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentistA->id,
            'starts_at' => '2027-01-11T12:30:00+03:00',
            'ends_at' => '2027-01-11T14:30:00+03:00',
            'reason' => 'Spans whole lunch',
        ])->assertUnprocessable()->assertJsonPath('code', 'during_lunch_break');

        // Saturday 2027-01-16 ending at 13:00 -> unaffected by 13:00-14:00 lunch
        $this->postJson('/api/v1/appointments', [
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentistA->id,
            'starts_at' => '2027-01-16T12:30:00+03:00',
            'ends_at' => '2027-01-16T13:00:00+03:00',
            'reason' => 'Saturday end slot',
        ])->assertCreated();

        // Admin validates lunch settings (end <= start rejected, outside working hours rejected)
        Sanctum::actingAs($this->admin);
        $this->putJson('/api/v1/settings', [
            'lunch_break_enabled' => true,
            'lunch_break_start' => '14:00',
            'lunch_break_end' => '13:00',
        ])->assertUnprocessable();

        $this->putJson('/api/v1/settings', [
            'lunch_break_enabled' => true,
            'lunch_break_start' => '07:00',
            'lunch_break_end' => '08:00',
        ])->assertUnprocessable();

        // Change lunch to 12:00-13:00 -> 12:00-12:30 blocked, 13:00-13:30 allowed!
        $this->putJson('/api/v1/settings', [
            'lunch_break_enabled' => true,
            'lunch_break_start' => '12:00',
            'lunch_break_end' => '13:00',
        ])->assertOk();

        Sanctum::actingAs($this->receptionist);
        $this->postJson('/api/v1/appointments', [
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentistA->id,
            'starts_at' => '2027-01-11T12:00:00+03:00',
            'ends_at' => '2027-01-11T12:30:00+03:00',
            'reason' => 'Inside custom 12-13 lunch',
        ])->assertUnprocessable()->assertJsonPath('code', 'during_lunch_break');

        $this->postJson('/api/v1/appointments', [
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentistA->id,
            'starts_at' => '2027-01-11T13:00:00+03:00',
            'ends_at' => '2027-01-11T13:30:00+03:00',
            'reason' => 'Allowed after custom 12-13 lunch',
        ])->assertCreated();

        // Disable lunch break -> 13:00-14:00 allowed
        Sanctum::actingAs($this->admin);
        $this->putJson('/api/v1/settings', [
            'lunch_break_enabled' => false,
        ])->assertOk();

        Sanctum::actingAs($this->receptionist);
        $this->postJson('/api/v1/appointments', [
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentistA->id,
            'starts_at' => '2027-01-11T13:30:00+03:00',
            'ends_at' => '2027-01-11T14:00:00+03:00',
            'reason' => 'Lunch disabled',
        ])->assertCreated();
    }

    public function test_lunch_break_public_availability_booking_confirmation_override_warning_and_dashboard(): void
    {
        $this->setWeeklyShifts($this->dentistA, [[1, '08:00', '17:00']]);
        $this->setWeeklyShifts($this->dentistB, [[1, '08:00', '17:00']]);

        // Public availability (single dentist & Any dentist) never offers 13:00 or 13:30, but offers 12:30 and 14:00
        $singleSlots = $this->getJson('/api/v1/public/availability?service_id='.$this->service->id.'&dentist_id='.$this->dentistA->id.'&date=2027-01-11')
            ->assertOk()->json('slots');
        $anySlots = $this->getJson('/api/v1/public/availability?service_id='.$this->service->id.'&date=2027-01-11')
            ->assertOk()->json('slots');

        foreach ([$singleSlots, $anySlots] as $slots) {
            $this->assertContains('2027-01-11T12:30:00+03:00', $slots);
            $this->assertNotContains('2027-01-11T13:00:00+03:00', $slots);
            $this->assertNotContains('2027-01-11T13:30:00+03:00', $slots);
            $this->assertContains('2027-01-11T14:00:00+03:00', $slots);
        }

        // Booking-request confirmation during lunch -> blocked for receptionist
        $booking = BookingRequest::factory()->create([
            'service_id' => $this->service->id,
            'preferred_dentist_id' => $this->dentistA->id,
            'preferred_starts_at' => '2027-01-11 13:00:00',
            'status' => 'new',
        ]);
        Sanctum::actingAs($this->receptionist);
        $this->postJson("/api/v1/booking-requests/{$booking->id}/confirm", [
            'dentist_id' => $this->dentistA->id,
            'starts_at' => '2027-01-11T13:00:00+03:00',
            'patient_id' => $this->patient->id,
            'override_shift' => true,
            'override_reason' => 'Receptionist attempt',
        ])->assertUnprocessable()->assertJsonPath('code', 'during_lunch_break');

        // Admin override with reason during lunch -> allowed and audited
        Sanctum::actingAs($this->admin);
        $this->postJson("/api/v1/booking-requests/{$booking->id}/confirm", [
            'dentist_id' => $this->dentistA->id,
            'starts_at' => '2027-01-11T13:00:00+03:00',
            'patient_id' => $this->patient->id,
            'override_shift' => true,
            'override_reason' => 'Emergency lunch override',
        ])->assertOk();

        $overriddenAppt = Appointment::where('override_reason', 'Emergency lunch override')->firstOrFail();
        $this->assertDatabaseHas('audit_logs', [
            'action' => 'schedule_override',
            'auditable_type' => 'Appointment',
            'auditable_id' => $overriddenAppt->id,
        ]);

        // Existing overlapping appointment produces warning when saving lunch setting (and is NOT cancelled)
        $saveRes = $this->putJson('/api/v1/settings', [
            'lunch_break_enabled' => true,
            'lunch_break_start' => '13:00',
            'lunch_break_end' => '14:00',
        ])->assertOk();
        $this->assertContains($overriddenAppt->id, array_column($saveRes->json('affected_appointments'), 'id'));
        $this->assertSame('confirmed', $overriddenAppt->fresh()->status);

        // Dashboard "Dentists on duty today" shows "lunch_break" during 13:00-14:00
        $this->travelTo(CarbonImmutable::parse('2027-01-11T13:15:00+03:00'));
        $duty = $this->getJson('/api/v1/schedules/on-duty-today')->assertOk()->json('data');
        $dentistARow = collect($duty)->firstWhere('dentist_id', $this->dentistA->id);
        $this->assertSame('lunch_break', $dentistARow['status']);
    }
}
