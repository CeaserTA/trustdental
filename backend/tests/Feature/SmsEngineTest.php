<?php

namespace Tests\Feature;

use App\Enums\Role;
use App\Models\Appointment;
use App\Models\Patient;
use App\Models\SmsMessage;
use App\Models\User;
use App\Services\SmsService;
use Database\Seeders\SettingSeeder;
use Database\Seeders\SmsSeeder;
use Database\Seeders\UserSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Artisan;
use Tests\TestCase;

class SmsEngineTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed([UserSeeder::class, SettingSeeder::class, SmsSeeder::class]);
    }

    public function test_uganda_phone_normalization_and_manual_send_respecting_opt_out(): void
    {
        $sms = app(SmsService::class);
        $this->assertSame('+256772123456', $sms->normalizeUgandaPhone('0772 123 456'));
        $this->assertSame('+256701442890', $sms->normalizeUgandaPhone('701442890'));
        $this->assertSame('+256752889110', $sms->normalizeUgandaPhone('+256 752 889 110'));

        $receptionist = User::where('role', Role::Receptionist)->firstOrFail();
        $patient = Patient::create([
            'patient_number' => 'TD-000901',
            'first_name' => 'Grace',
            'last_name' => 'Namukasa',
            'date_of_birth' => '1992-03-12',
            'gender' => 'female',
            'phone' => '0772 123 456',
            'registered_by' => $receptionist->id,
        ]);

        // Manual send succeeds with normalized +256 phone
        $this->actingAs($receptionist)->postJson('/api/v1/sms/messages', [
            'patient_id' => $patient->id,
            'phone' => '0772 123 456',
            'body' => 'Hello Grace, your crown is ready for fitting.',
        ])->assertCreated()
            ->assertJsonPath('data.phone', '+256772123456')
            ->assertJsonPath('data.status', 'sent');

        // Opt patient out => subsequent manual send rejected with 422
        $this->actingAs($receptionist)->patchJson("/api/v1/patients/{$patient->id}/sms-opt-out", [
            'sms_opt_out' => true,
        ])->assertOk()->assertJsonPath('data.sms_opt_out', true);

        $this->actingAs($receptionist)->postJson('/api/v1/sms/messages', [
            'patient_id' => $patient->id,
            'phone' => '0772 123 456',
            'body' => 'Should be blocked',
        ])->assertStatus(422);
    }

    public function test_failed_sms_can_be_resent_and_automated_reminders_prevent_duplicates(): void
    {
        $admin = User::where('role', Role::Admin)->firstOrFail();
        $dentist = User::where('role', Role::Dentist)->where('is_active', true)->firstOrFail();
        $receptionist = User::where('role', Role::Receptionist)->firstOrFail();

        // Number ending in 0000 triggers FakeSmsProvider failure
        $failRes = $this->actingAs($receptionist)->postJson('/api/v1/sms/messages', [
            'phone' => '+256 772 110 000',
            'body' => 'Test failure',
        ])->assertCreated()->assertJsonPath('data.status', 'failed');

        $msgId = $failRes->json('data.id');
        // Update phone to valid number and resend
        SmsMessage::where('id', $msgId)->update(['phone' => '+256772110001']);
        $this->actingAs($receptionist)->postJson("/api/v1/sms/messages/{$msgId}/resend")
            ->assertOk()
            ->assertJsonPath('data.status', 'sent');

        // Automated appointment reminder runs once and skips duplicate on second run
        $patient = Patient::create([
            'patient_number' => 'TD-000902',
            'first_name' => 'David',
            'last_name' => 'Okello',
            'date_of_birth' => '1986-07-24',
            'gender' => 'male',
            'phone' => '+256 701 442 890',
            'registered_by' => $receptionist->id,
        ]);

        Appointment::create([
            'patient_id' => $patient->id,
            'dentist_id' => $dentist->id,
            'starts_at' => now()->addHours(4),
            'ends_at' => now()->addHours(5),
            'status' => 'confirmed',
            'reason' => 'Scaling',
            'created_by' => $receptionist->id,
        ]);

        Artisan::call('clinic:send-sms-reminders');
        $countAfterFirst = SmsMessage::where('event_type', 'reminder')->count();
        $this->assertSame(1, $countAfterFirst);

        // Running again must NOT send a duplicate
        Artisan::call('clinic:send-sms-reminders');
        $this->assertSame(1, SmsMessage::where('event_type', 'reminder')->count());

        // Role check: Dentist cannot access SMS templates or automations (403); Admin can
        $this->actingAs($dentist)->getJson('/api/v1/sms/templates')->assertForbidden();
        $this->actingAs($admin)->getJson('/api/v1/sms/automations')->assertOk();
    }
}
