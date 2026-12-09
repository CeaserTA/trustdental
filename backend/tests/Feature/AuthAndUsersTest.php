<?php

namespace Tests\Feature;

use App\Enums\Role;
use App\Models\AuditLog;
use App\Models\User;
use Database\Seeders\SettingSeeder;
use Database\Seeders\UserSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\RateLimiter;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class AuthAndUsersTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(UserSeeder::class);
        $this->seed(SettingSeeder::class);
    }

    public function test_all_four_seeded_roles_can_login_and_logins_are_audited(): void
    {
        $accounts = [
            'admin@trustdental.ug' => 'admin',
            'ruth.nabukenya@trustdental.ug' => 'dentist',
            'brenda.nakato@trustdental.ug' => 'receptionist',
            'ronald.mugisha@trustdental.ug' => 'accountant',
        ];

        foreach ($accounts as $email => $expectedRole) {
            $res = $this->postJson('/api/v1/auth/login', [
                'email' => $email,
                'password' => 'Password123!',
            ]);

            $res->assertOk()
                ->assertJsonPath('data.email', $email)
                ->assertJsonPath('data.role', $expectedRole);
        }

        $this->assertEquals(4, AuditLog::where('action', 'login')->count());
    }

    public function test_deactivated_user_cannot_login_and_attempt_is_audited(): void
    {
        $res = $this->postJson('/api/v1/auth/login', [
            'email' => 'sarah.nambi@trustdental.ug',
            'password' => 'Password123!',
        ]);

        $res->assertStatus(403)
            ->assertJsonFragment(['message' => 'This account has been deactivated. Contact the clinic administrator.']);

        $this->assertDatabaseHas('audit_logs', [
            'action' => 'login_failed',
            'auditable_type' => 'User',
        ]);
    }

    public function test_repeated_failed_logins_trigger_lockout_and_audit_entries(): void
    {
        $email = 'brenda.nakato@trustdental.ug';
        RateLimiter::clear('login:'.$email.'|127.0.0.1');

        for ($i = 1; $i <= 4; $i++) {
            $this->postJson('/api/v1/auth/login', [
                'email' => $email,
                'password' => 'WrongPass!',
            ])->assertStatus(422);
        }

        $this->postJson('/api/v1/auth/login', [
            'email' => $email,
            'password' => 'WrongPass!',
        ])->assertStatus(429);

        $this->assertGreaterThanOrEqual(5, AuditLog::where('action', 'login_failed')->count());
    }

    public function test_only_admin_can_access_users_endpoints(): void
    {
        $nonAdmins = User::whereIn('role', [
            Role::Dentist->value,
            Role::Receptionist->value,
            Role::Accountant->value,
        ])->where('is_active', true)->get();

        foreach ($nonAdmins as $staff) {
            Sanctum::actingAs($staff);
            $this->getJson('/api/v1/users')->assertStatus(403);
            $this->putJson('/api/v1/settings', ['clinic_name' => 'Hacked'])->assertStatus(403);
        }

        $admin = User::where('email', 'admin@trustdental.ug')->firstOrFail();
        Sanctum::actingAs($admin);

        $this->getJson('/api/v1/users')
            ->assertOk()
            ->assertJsonStructure(['data', 'meta' => ['current_page', 'per_page', 'total', 'last_page']]);
    }

    public function test_admin_can_create_update_deactivate_and_audit_user_changes(): void
    {
        $admin = User::where('email', 'admin@trustdental.ug')->firstOrFail();
        Sanctum::actingAs($admin);

        // Create user
        $createRes = $this->postJson('/api/v1/users', [
            'name' => 'Dr. Wasswa Peter',
            'email' => 'peter.wasswa@trustdental.ug',
            'phone' => '+256 772 300 400',
            'role' => 'dentist',
            'password' => 'TempPass123!',
        ]);
        $createRes->assertStatus(201)->assertJsonPath('data.role', 'dentist');
        $createdId = $createRes->json('data.id');

        // Update user
        $this->putJson("/api/v1/users/{$createdId}", [
            'name' => 'Dr. Wasswa Peter',
            'email' => 'peter.wasswa@trustdental.ug',
            'phone' => '+256 772 300 401',
            'role' => 'admin',
        ])->assertOk()->assertJsonPath('data.role', 'admin');

        // Cannot deactivate self
        $this->postJson("/api/v1/users/{$admin->id}/deactivate")->assertStatus(422);

        // Deactivate created user
        $this->postJson("/api/v1/users/{$createdId}/deactivate")
            ->assertOk()
            ->assertJsonPath('data.is_active', false);

        // Verify audit logs recorded created & updated with old/new values
        $this->assertDatabaseHas('audit_logs', [
            'action' => 'created',
            'auditable_type' => 'User',
            'auditable_id' => $createdId,
        ]);

        $updateLog = AuditLog::where('action', 'updated')
            ->where('auditable_type', 'User')
            ->where('auditable_id', $createdId)
            ->first();
        $this->assertNotNull($updateLog);
        $this->assertEquals('dentist', $updateLog->old_values['role']);
        $this->assertEquals('admin', $updateLog->new_values['role']);
    }

    public function test_accountant_sees_only_financial_audit_logs_while_dentist_gets_403(): void
    {
        AuditLog::record('created', 'Payment', 1, null, ['amount' => 100000], true);
        AuditLog::record('updated', 'MedicalHistory', 101, null, ['allergies' => 'Penicillin'], false);

        $dentist = User::where('email', 'ruth.nabukenya@trustdental.ug')->firstOrFail();
        Sanctum::actingAs($dentist);
        $this->getJson('/api/v1/audit-logs')->assertStatus(403);

        $accountant = User::where('email', 'ronald.mugisha@trustdental.ug')->firstOrFail();
        Sanctum::actingAs($accountant);
        $accRes = $this->getJson('/api/v1/audit-logs')->assertOk();
        $types = collect($accRes->json('data'))->pluck('auditable_type')->all();
        $this->assertContains('Payment', $types);
        $this->assertNotContains('MedicalHistory', $types);
    }

    public function test_authenticated_user_can_change_password(): void
    {
        $user = User::where('email', 'brenda.nakato@trustdental.ug')->firstOrFail();
        Sanctum::actingAs($user);

        $this->putJson('/api/v1/auth/password', [
            'current_password' => 'Password123!',
            'password' => 'NewSecurePass1!',
            'password_confirmation' => 'NewSecurePass1!',
        ])->assertOk();

        $user->refresh();
        $this->assertTrue(Hash::check('NewSecurePass1!', $user->password));
    }

    public function test_admin_creates_user_with_one_time_invite_link_that_expires_after_use(): void
    {
        $admin = User::where('email', 'admin@trustdental.ug')->firstOrFail();
        Sanctum::actingAs($admin);

        $createRes = $this->postJson('/api/v1/users', [
            'name' => 'Dr. Kato Ivan',
            'email' => 'ivan.kato@trustdental.ug',
            'phone' => '+256 772 881 990',
            'role' => 'dentist',
        ]);
        $createRes->assertCreated();
        $inviteLink = $createRes->json('invite_link');
        $this->assertNotEmpty($inviteLink);

        // Link is visible to Admin in pending-invites
        $pending = $this->getJson('/api/v1/users/pending-invites')->assertOk();
        $this->assertCount(1, $pending->json('data'));
        $this->assertSame('ivan.kato@trustdental.ug', $pending->json('data.0.user_email'));

        // Extract token from invite URL
        parse_str(parse_url($inviteLink, PHP_URL_QUERY), $query);
        $token = $query['token'];

        // User sets their own password using the one-time link
        $this->postJson('/api/v1/auth/reset-password', [
            'email' => 'ivan.kato@trustdental.ug',
            'token' => $token,
            'password' => 'MyBrandNewPass1!',
            'password_confirmation' => 'MyBrandNewPass1!',
        ])->assertOk();

        // Pending invites list is now empty (link expired immediately after use)
        $this->getJson('/api/v1/users/pending-invites')
            ->assertOk()
            ->assertJsonCount(0, 'data');

        // Reusing the same link fails with 422
        $this->postJson('/api/v1/auth/reset-password', [
            'email' => 'ivan.kato@trustdental.ug',
            'token' => $token,
            'password' => 'AnotherPass1!',
            'password_confirmation' => 'AnotherPass1!',
        ])->assertStatus(422);
    }
}
