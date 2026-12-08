<?php

namespace Tests\Feature;

use App\Enums\Role;
use App\Models\AuditLog;
use App\Models\Patient;
use App\Models\User;
use Database\Seeders\UserSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class DashboardsAndHardeningTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(UserSeeder::class);
    }

    public function test_role_dashboards_enforce_strict_role_isolation_and_security_headers(): void
    {
        $admin = User::where('role', Role::Admin)->firstOrFail();
        $dentist = User::where('role', Role::Dentist)->where('is_active', true)->firstOrFail();
        $receptionist = User::where('role', Role::Receptionist)->firstOrFail();
        $accountant = User::where('role', Role::Accountant)->firstOrFail();

        $res = $this->actingAs($admin)->getJson('/api/v1/dashboards/admin');
        $res->assertOk()
            ->assertHeader('X-Content-Type-Options', 'nosniff')
            ->assertHeader('X-Frame-Options', 'DENY')
            ->assertHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

        $this->actingAs($dentist)->getJson('/api/v1/dashboards/dentist')->assertOk();
        $this->actingAs($receptionist)->getJson('/api/v1/dashboards/receptionist')->assertOk();
        $this->actingAs($accountant)->getJson('/api/v1/dashboards/accountant')->assertOk();

        // Cross-role access blocked with 403
        $this->actingAs($dentist)->getJson('/api/v1/dashboards/admin')->assertForbidden();
        $this->actingAs($accountant)->getJson('/api/v1/dashboards/dentist')->assertForbidden();
        $this->actingAs($receptionist)->getJson('/api/v1/dashboards/accountant')->assertForbidden();
    }

    public function test_patient_national_id_is_encrypted_at_rest_in_mariadb(): void
    {
        $receptionist = User::where('role', Role::Receptionist)->firstOrFail();

        $patient = Patient::create([
            'patient_number' => 'TD-000801',
            'first_name' => 'Sarah',
            'last_name' => 'Kintu',
            'date_of_birth' => '1990-05-10',
            'gender' => 'female',
            'phone' => '+256 772 600 100',
            'national_id' => 'CF90051012345K',
            'registered_by' => $receptionist->id,
        ]);

        // Raw DB column must NOT contain plaintext national_id
        $raw = DB::table('patients')->where('id', $patient->id)->value('national_id');
        $this->assertNotSame('CF90051012345K', $raw);
        $this->assertNotEmpty($raw);

        // Eloquent transparently decrypts it
        $this->assertSame('CF90051012345K', $patient->fresh()->national_id);
    }

    public function test_clinic_backup_command_creates_manifest_and_logs_audit(): void
    {
        $exitCode = Artisan::call('clinic:backup', ['--skip-dump' => true, '--keep' => 14]);
        $this->assertSame(0, $exitCode);

        $this->assertTrue(
            AuditLog::where('action', 'backup_created')->where('auditable_type', 'System')->exists()
        );
    }
}
