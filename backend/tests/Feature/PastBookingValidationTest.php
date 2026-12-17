<?php

namespace Tests\Feature;

use App\Enums\Role;
use App\Models\Appointment;
use App\Models\AuditLog;
use App\Models\BookingRequest;
use App\Models\DentistShift;
use App\Models\Patient;
use App\Models\Service;
use App\Models\Setting;
use App\Models\User;
use App\Services\AppointmentService;
use Carbon\CarbonImmutable;
use Database\Seeders\WebsiteContentSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class PastBookingValidationTest extends TestCase
{
    use RefreshDatabase;

    private User $admin;
    private User $receptionist;
    private User $dentist;
    private Patient $patient;
    private Service $service;

    protected function setUp(): void
    {
        parent::setUp();

        // Ensure server PHP default timezone is UTC to prove Africa/Kampala rules work regardless of server TZ.
        date_default_timezone_set('UTC');

        $this->seed(WebsiteContentSeeder::class);

        $this->admin = User::factory()->create(['role' => Role::Admin, 'is_active' => true]);
        $this->receptionist = User::factory()->create(['role' => Role::Receptionist, 'is_active' => true]);
        $this->dentist = User::factory()->create([
            'name' => 'Dr. Okello Denis',
            'role' => Role::Dentist,
            'schedule_mode' => 'weekly',
            'is_active' => true,
        ]);

        // Give dentist full Mon-Sat shifts matching clinic hours
        foreach ([1, 2, 3, 4, 5] as $day) {
            DentistShift::create([
                'user_id' => $this->dentist->id,
                'weekday' => $day,
                'start_time' => '08:00',
                'end_time' => '17:00',
            ]);
        }
        DentistShift::create([
            'user_id' => $this->dentist->id,
            'weekday' => 6,
            'start_time' => '09:00',
            'end_time' => '13:00',
        ]);

        $this->patient = Patient::create([
            'patient_number' => 'TD-000801',
            'first_name' => 'Grace',
            'last_name' => 'Namukasa',
            'date_of_birth' => '1992-04-10',
            'gender' => 'female',
            'phone' => '+256772555666',
            'registered_by' => $this->admin->id,
        ]);

        $this->service = Service::create([
            'code' => 'CHK-1',
            'name' => 'Check-up and cleaning',
            'category' => 'Consultation',
            'default_price' => 50000,
            'is_active' => true,
            'show_on_website' => true,
        ]);
    }

    public function test_booking_within_grace_at_limit_and_one_minute_past_grace(): void
    {
        // Freeze at Thursday 2027-01-14 16:35 Kampala (13:35 UTC)
        $this->travelTo(CarbonImmutable::parse('2027-01-14T16:35:00+03:00'));
        Sanctum::actingAs($this->receptionist);

        // 16:30 is 5 minutes ago -> within 15-minute grace -> ALLOWED (ends at 17:00)
        $this->postJson('/api/v1/appointments', [
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentist->id,
            'starts_at' => '2027-01-14T16:30:00+03:00',
            'ends_at' => '2027-01-14T17:00:00+03:00',
            'reason' => 'Within grace',
        ])->assertCreated();

        // 16:20 is exactly 15 minutes ago -> at grace limit -> ALLOWED
        $this->postJson('/api/v1/appointments', [
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentist->id,
            'starts_at' => '2027-01-14T16:20:00+03:00',
            'ends_at' => '2027-01-14T16:30:00+03:00',
            'reason' => 'At grace boundary',
        ])->assertCreated();

        // 16:19 is 16 minutes ago (1 min past grace) -> BLOCKED
        $this->postJson('/api/v1/appointments', [
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentist->id,
            'starts_at' => '2027-01-14T16:19:00+03:00',
            'ends_at' => '2027-01-14T16:20:00+03:00',
            'reason' => 'Past grace',
        ])->assertStatus(422)
            ->assertJsonPath('code', 'in_the_past')
            ->assertJsonPath('message', 'This time has already passed. Please choose a later time.');

        // 16:00 at 16:35 Kampala -> BLOCKED
        $this->postJson('/api/v1/appointments', [
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentist->id,
            'starts_at' => '2027-01-14T16:00:00+03:00',
            'ends_at' => '2027-01-14T16:20:00+03:00',
            'reason' => 'Past 16:00',
        ])->assertStatus(422)
            ->assertJsonPath('code', 'in_the_past');
    }

    public function test_changing_grace_setting_to_zero_blocks_one_minute_in_past(): void
    {
        $this->travelTo(CarbonImmutable::parse('2027-01-14T10:01:00+03:00'));

        Setting::updateOrCreate(['key' => 'booking_past_grace_minutes'], ['value' => '0']);

        Sanctum::actingAs($this->receptionist);

        // 10:00 is 1 minute in the past with 0 grace -> BLOCKED
        $this->postJson('/api/v1/appointments', [
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentist->id,
            'starts_at' => '2027-01-14T10:00:00+03:00',
            'ends_at' => '2027-01-14T10:30:00+03:00',
            'reason' => 'One minute past with zero grace',
        ])->assertStatus(422)
            ->assertJsonPath('code', 'in_the_past');

        // Raise grace to 30 minutes -> 09:40 (21 min ago) is ALLOWED
        Setting::updateOrCreate(['key' => 'booking_past_grace_minutes'], ['value' => '30']);

        $this->postJson('/api/v1/appointments', [
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentist->id,
            'starts_at' => '2027-01-14T09:40:00+03:00',
            'ends_at' => '2027-01-14T10:00:00+03:00',
            'reason' => 'Allowed with 30m grace',
        ])->assertCreated();
    }

    public function test_utc_server_timezone_still_treats_kampala_1600_as_past_at_1330_utc(): void
    {
        // Server clock is 13:30 UTC == 16:30 Africa/Kampala
        date_default_timezone_set('UTC');
        $this->travelTo(CarbonImmutable::parse('2027-01-14 13:30:00', 'UTC'));

        Sanctum::actingAs($this->receptionist);

        // 16:00 Kampala is 30 min in the past (even though 13:30 UTC < 16:00)
        $res = $this->postJson('/api/v1/appointments', [
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentist->id,
            'starts_at' => '2027-01-14T16:00:00+03:00',
            'ends_at' => '2027-01-14T16:30:00+03:00',
            'reason' => 'UTC vs Kampala test',
        ]);

        $res->assertStatus(422)
            ->assertJsonPath('code', 'in_the_past')
            ->assertHeader('X-Clinic-Now', '2027-01-14T16:30:00+03:00');
    }

    public function test_opening_hours_block_appointment_running_past_closing_and_never_allow_override(): void
    {
        // Thursday 2027-01-14 10:00 Kampala (clinic open 08:00-17:00)
        $this->travelTo(CarbonImmutable::parse('2027-01-14T10:00:00+03:00'));
        Sanctum::actingAs($this->admin);

        // 60-minute appointment at 16:30 -> ends 17:30 -> BLOCKED even with Admin override
        $this->postJson('/api/v1/appointments', [
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentist->id,
            'starts_at' => '2027-01-14T16:30:00+03:00',
            'ends_at' => '2027-01-14T17:30:00+03:00',
            'reason' => 'Runs past closing',
            'override_shift' => true,
            'override_reason' => 'Trying to override closing time',
        ])->assertStatus(422)
            ->assertJsonPath('code', 'outside_opening_hours')
            ->assertJsonPath('can_override', false)
            ->assertJsonPath('message', 'The clinic is open 08:00 to 17:00 on Thursday. This appointment would end at 17:30.');

        // Ending exactly at 17:00 -> ALLOWED
        $this->postJson('/api/v1/appointments', [
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentist->id,
            'starts_at' => '2027-01-14T16:30:00+03:00',
            'ends_at' => '2027-01-14T17:00:00+03:00',
            'reason' => 'Ends right at closing',
        ])->assertCreated();
    }

    public function test_saturday_hours_and_closed_sunday_are_enforced(): void
    {
        // Friday 2027-01-15 10:00 Kampala
        $this->travelTo(CarbonImmutable::parse('2027-01-15T10:00:00+03:00'));
        Sanctum::actingAs($this->receptionist);

        // Saturday 2027-01-16 is 09:00-13:00: 12:30-13:00 allowed
        $this->postJson('/api/v1/appointments', [
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentist->id,
            'starts_at' => '2027-01-16T12:30:00+03:00',
            'ends_at' => '2027-01-16T13:00:00+03:00',
            'reason' => 'Saturday closing slot',
        ])->assertCreated();

        // Saturday 12:30-13:30 blocked by opening hours
        $this->postJson('/api/v1/appointments', [
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentist->id,
            'starts_at' => '2027-01-16T12:30:00+03:00',
            'ends_at' => '2027-01-16T13:30:00+03:00',
            'reason' => 'Saturday past 13:00',
        ])->assertStatus(422)
            ->assertJsonPath('code', 'outside_opening_hours');

        // Sunday 2027-01-17 is closed
        $this->postJson('/api/v1/appointments', [
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentist->id,
            'starts_at' => '2027-01-17T10:00:00+03:00',
            'ends_at' => '2027-01-17T10:30:00+03:00',
            'reason' => 'Closed Sunday',
        ])->assertStatus(422)
            ->assertJsonPath('code', 'outside_opening_hours');
    }

    public function test_admin_override_for_past_time_is_audited_and_receptionist_blocked_by_default(): void
    {
        $this->travelTo(CarbonImmutable::parse('2027-01-14T15:00:00+03:00'));

        // Receptionist cannot override past time by default
        Sanctum::actingAs($this->receptionist);
        $this->postJson('/api/v1/appointments', [
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentist->id,
            'starts_at' => '2027-01-14T10:00:00+03:00',
            'ends_at' => '2027-01-14T10:30:00+03:00',
            'reason' => 'Backfilled walk-in',
            'override_shift' => true,
            'override_reason' => 'Emergency backfill',
        ])->assertStatus(422)
            ->assertJsonPath('code', 'in_the_past')
            ->assertJsonPath('can_override', false);

        // Admin CAN override with a required reason and gets audited
        Sanctum::actingAs($this->admin);
        $created = $this->postJson('/api/v1/appointments', [
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentist->id,
            'starts_at' => '2027-01-14T10:00:00+03:00',
            'ends_at' => '2027-01-14T10:30:00+03:00',
            'reason' => 'Backfilled walk-in',
            'override_shift' => true,
            'override_reason' => 'Backfilling morning emergency visit',
        ])->assertCreated();

        $apptId = $created->json('data.id');
        $this->assertDatabaseHas('appointments', [
            'id' => $apptId,
            'override_reason' => 'Backfilling morning emergency visit',
            'overridden_by' => $this->admin->id,
        ]);
        $this->assertDatabaseHas('audit_logs', [
            'action' => 'schedule_override',
            'auditable_type' => 'Appointment',
            'auditable_id' => $apptId,
        ]);
    }

    public function test_reschedule_into_past_blocked_but_editing_status_and_notes_of_past_appointment_works(): void
    {
        $this->travelTo(CarbonImmutable::parse('2027-01-14T15:00:00+03:00'));

        // Existing future appointment
        $future = Appointment::create([
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentist->id,
            'starts_at' => AppointmentService::calendarInput('2027-01-15T10:00:00+03:00'),
            'ends_at' => AppointmentService::calendarInput('2027-01-15T10:30:00+03:00'),
            'status' => 'scheduled',
            'reason' => 'Follow-up',
            'created_by' => $this->admin->id,
        ]);

        // Existing past appointment
        $past = Appointment::create([
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentist->id,
            'starts_at' => AppointmentService::calendarInput('2027-01-14T09:00:00+03:00'),
            'ends_at' => AppointmentService::calendarInput('2027-01-14T09:30:00+03:00'),
            'status' => 'confirmed',
            'reason' => 'Morning check-up',
            'created_by' => $this->admin->id,
        ]);

        Sanctum::actingAs($this->receptionist);

        // Rescheduling future appointment into the past -> BLOCKED
        $this->putJson("/api/v1/appointments/{$future->id}", [
            'starts_at' => '2027-01-14T10:00:00+03:00',
            'ends_at' => '2027-01-14T10:30:00+03:00',
        ])->assertStatus(422)
            ->assertJsonPath('code', 'in_the_past');

        // Editing notes on an already-past appointment (without changing time) -> ALLOWED
        $this->putJson("/api/v1/appointments/{$past->id}", [
            'notes' => 'Patient arrived late and was seen.',
        ])->assertOk()
            ->assertJsonPath('data.notes', 'Patient arrived late and was seen.');

        // Editing status on an already-past appointment -> ALLOWED
        $this->patchJson("/api/v1/appointments/{$past->id}/status", [
            'status' => 'completed',
        ])->assertOk()
            ->assertJsonPath('data.status', 'completed');
    }

    public function test_booking_request_confirm_for_past_time_asks_for_new_time(): void
    {
        $this->travelTo(CarbonImmutable::parse('2027-01-14T15:00:00+03:00'));

        $requestRow = BookingRequest::create([
            'reference' => 'BR-111222333444',
            'service_id' => $this->service->id,
            'preferred_dentist_id' => $this->dentist->id,
            'preferred_starts_at' => '2027-01-14 10:00:00',
            'full_name' => 'Grace Namukasa',
            'phone' => '+256772555666',
            'is_returning_patient' => 'yes',
            'consent_text_version' => 1,
            'consent_given_at' => now()->subDay(),
            'status' => 'new',
        ]);

        Sanctum::actingAs($this->receptionist);

        $this->postJson("/api/v1/booking-requests/{$requestRow->id}/confirm", [
            'dentist_id' => $this->dentist->id,
            'starts_at' => '2027-01-14T10:00:00+03:00',
            'patient_id' => $this->patient->id,
        ])->assertStatus(422)
            ->assertJsonPath('code', 'in_the_past')
            ->assertJsonPath('message', 'The requested time has already passed. Please choose a new date and time.');
    }

    public function test_public_availability_never_returns_past_times_and_respects_notice(): void
    {
        // Thursday 2027-01-14 11:15 Kampala; default minimum notice = 120 minutes -> earliest slot 13:15 -> lunch 13:00-14:00 -> earliest 14:00
        $this->travelTo(CarbonImmutable::parse('2027-01-14T11:15:00+03:00'));

        $res = $this->getJson("/api/v1/public/availability?service_id={$this->service->id}&dentist_id={$this->dentist->id}&date=2027-01-14");
        $res->assertOk();

        $slots = $res->json('slots');
        $this->assertNotEmpty($slots);
        foreach ($slots as $slotIso) {
            $slot = CarbonImmutable::parse($slotIso);
            $this->assertTrue($slot->gte(CarbonImmutable::parse('2027-01-14T14:00:00+03:00')), "Slot {$slotIso} should be >= 14:00");
        }
    }

    public function test_past_and_still_open_filter_and_count(): void
    {
        $this->travelTo(CarbonImmutable::parse('2027-01-14T15:00:00+03:00'));

        // 2 past & open (scheduled + confirmed, ends_at < 15:00)
        $pastScheduled = Appointment::create([
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentist->id,
            'starts_at' => AppointmentService::calendarInput('2027-01-14T09:00:00+03:00'),
            'ends_at' => AppointmentService::calendarInput('2027-01-14T09:30:00+03:00'),
            'status' => 'scheduled',
            'reason' => 'Past scheduled',
            'created_by' => $this->admin->id,
        ]);
        $pastConfirmed = Appointment::create([
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentist->id,
            'starts_at' => AppointmentService::calendarInput('2027-01-14T10:00:00+03:00'),
            'ends_at' => AppointmentService::calendarInput('2027-01-14T10:30:00+03:00'),
            'status' => 'confirmed',
            'reason' => 'Past confirmed',
            'created_by' => $this->admin->id,
        ]);
        // Past completed (should NOT be counted)
        Appointment::create([
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentist->id,
            'starts_at' => AppointmentService::calendarInput('2027-01-14T11:00:00+03:00'),
            'ends_at' => AppointmentService::calendarInput('2027-01-14T11:30:00+03:00'),
            'status' => 'completed',
            'reason' => 'Already completed',
            'created_by' => $this->admin->id,
        ]);
        // Future scheduled (should NOT be counted)
        Appointment::create([
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->dentist->id,
            'starts_at' => AppointmentService::calendarInput('2027-01-14T16:00:00+03:00'),
            'ends_at' => AppointmentService::calendarInput('2027-01-14T16:30:00+03:00'),
            'status' => 'scheduled',
            'reason' => 'Future scheduled',
            'created_by' => $this->admin->id,
        ]);

        Sanctum::actingAs($this->receptionist);

        $res = $this->getJson('/api/v1/appointments?past_open=1');
        $res->assertOk()
            ->assertJsonPath('meta.past_open_count', 2)
            ->assertJsonCount(2, 'data');

        $ids = collect($res->json('data'))->pluck('id')->all();
        $this->assertEqualsCanonicalizing([$pastScheduled->id, $pastConfirmed->id], $ids);
    }
}
