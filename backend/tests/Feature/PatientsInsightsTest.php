<?php

namespace Tests\Feature;

use App\Enums\Role;
use App\Models\Patient;
use App\Models\User;
use App\Services\PatientInsightsService;
use App\Services\PatientSummaryService;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class PatientsInsightsTest extends TestCase
{
    use RefreshDatabase;

    private User $admin;
    private User $receptionist;
    private User $dentist;
    private User $accountant;

    protected function setUp(): void
    {
        parent::setUp();

        // Anchor to Wednesday 2027-01-20 12:00 Kampala (UTC+03:00)
        $this->travelTo(CarbonImmutable::parse('2027-01-20T12:00:00+03:00'));
        PatientSummaryService::clearCache();

        $this->admin = User::factory()->create(['role' => Role::Admin, 'is_active' => true]);
        $this->receptionist = User::factory()->create(['role' => Role::Receptionist, 'is_active' => true]);
        $this->dentist = User::factory()->create(['role' => Role::Dentist, 'is_active' => true]);
        $this->accountant = User::factory()->create(['role' => Role::Accountant, 'is_active' => true]);
    }

    private function makePatient(array $attrs = [], ?string $createdAtIso = null): Patient
    {
        static $seq = 2000;
        $seq++;

        $patient = Patient::create($attrs + [
            'patient_number' => sprintf('TD-%06d', $seq),
            'first_name' => 'Insight',
            'last_name' => "Patient{$seq}",
            'date_of_birth' => '1995-01-10',
            'gender' => 'female',
            'phone' => '+256772'.sprintf('%06d', $seq),
            'registered_by' => $this->admin->id,
            'registration_source' => 'walk_in',
        ]);

        if ($createdAtIso !== null) {
            $appTz = (string) config('app.timezone', 'UTC');
            DB::table('patients')->where('id', $patient->id)->update([
                'created_at' => CarbonImmutable::parse($createdAtIso)->setTimezone($appTz)->toDateTimeString(),
            ]);
        }

        return $patient->fresh();
    }

    public function test_kampala_month_and_week_boundaries_zero_filling_and_monday_weeks(): void
    {
        // Patient registered at 2026-12-31 23:30 UTC == 2027-01-01 02:30 Africa/Kampala -> MUST count in Jan 2027!
        $this->makePatient(['registration_source' => 'website'], '2026-12-31T23:30:00Z');
        // Patient registered at 2026-12-31 20:30 UTC == 2026-12-31 23:30 Africa/Kampala -> MUST count in Dec 2026!
        $this->makePatient(['registration_source' => 'walk_in'], '2026-12-31T20:30:00Z');
        // Patient registered in Jan 2027
        $this->makePatient(['registration_source' => 'other'], '2027-01-19T10:00:00+03:00');

        PatientInsightsService::clearCache();
        Sanctum::actingAs($this->admin);

        // 12m monthly: 12 zero-filled periods ending Jan 2027
        $res12m = $this->getJson('/api/v1/patients/insights?range=12m')->assertOk()->json('data');
        $this->assertSame('monthly', $res12m['granularity']);
        $this->assertCount(12, $res12m['new_patients']['series']);

        $byMonth = collect($res12m['new_patients']['series'])->keyBy('period_start');
        $this->assertSame(1, $byMonth['2026-12-01']['count']);
        $this->assertSame(2, $byMonth['2027-01-01']['count']);
        $this->assertSame(0, $byMonth['2026-06-01']['count']); // zero-filled empty month

        // Registration source totals equal total patients in range
        $this->assertSame(
            $res12m['new_patients']['total_in_range'],
            $res12m['registration_source']['totals']['walk_in']
                + $res12m['registration_source']['totals']['website']
                + $res12m['registration_source']['totals']['other']
        );
        $this->assertCount(6, $res12m['registration_source']['series']);

        // 30d weekly: every period_start is a Monday
        $res30d = $this->getJson('/api/v1/patients/insights?range=30d')->assertOk()->json('data');
        $this->assertSame('weekly', $res30d['granularity']);
        foreach ($res30d['new_patients']['series'] as $pt) {
            $d = CarbonImmutable::parse($pt['period_start'], 'Africa/Kampala');
            $this->assertSame(CarbonImmutable::MONDAY, $d->dayOfWeek, "Period {$pt['period_start']} must start on Monday");
        }
    }

    public function test_age_group_boundaries_gender_and_view_list_filter_parity(): void
    {
        // Today in Kampala is 2027-01-20
        $this->makePatient(['date_of_birth' => '2014-01-20', 'gender' => 'female', 'registration_source' => 'walk_in']); // 13 -> 13-17
        $this->makePatient(['date_of_birth' => '2014-01-21', 'gender' => 'male', 'registration_source' => 'website']);   // 12 -> 0-12
        $this->makePatient(['date_of_birth' => '2009-01-21', 'gender' => 'female', 'registration_source' => 'website']); // 17 -> 13-17
        $this->makePatient(['date_of_birth' => '2009-01-20', 'gender' => 'male', 'registration_source' => 'walk_in']);   // 18 -> 18-59
        $this->makePatient(['date_of_birth' => '1967-01-21', 'gender' => 'female', 'registration_source' => 'walk_in']); // 59 -> 18-59
        $this->makePatient(['date_of_birth' => '1967-01-20', 'gender' => 'other', 'registration_source' => 'other']);    // 60 -> 60+ (gender -> not_recorded)

        PatientInsightsService::clearCache();
        Sanctum::actingAs($this->admin);

        $data = $this->getJson('/api/v1/patients/insights?range=12m')->assertOk()->json('data');
        $ages = collect($data['age_distribution'])->keyBy('key');

        $this->assertSame(1, $ages['0-12']['count']);
        $this->assertSame(2, $ages['13-17']['count']);
        $this->assertSame(2, $ages['18-59']['count']);
        $this->assertSame(1, $ages['60+']['count']);
        $this->assertSame(0, $ages['not_recorded']['count']);

        $this->assertSame(3, $data['gender']['female']);
        $this->assertSame(2, $data['gender']['male']);
        $this->assertSame(1, $data['gender']['not_recorded']);
        $this->assertSame(6, $data['gender']['total']);

        // Every View list filter MUST return meta.total equal to its chart count!
        $this->assertSame(
            $data['new_patients']['total_in_range'],
            $this->getJson("/api/v1/patients?registered_from={$data['range_start']}&registered_to={$data['range_end']}")
                ->assertOk()->json('meta.total')
        );
        $this->assertSame(
            $data['registration_source']['totals']['website'],
            $this->getJson('/api/v1/patients?registration_source=website')->assertOk()->json('meta.total')
        );
        foreach ($data['age_distribution'] as $group) {
            $this->assertSame(
                $group['count'],
                $this->getJson("/api/v1/patients?age_group={$group['key']}")->assertOk()->json('meta.total'),
                "Age group {$group['key']} list count must equal chart count"
            );
        }
        $this->assertSame(
            $data['gender']['female'],
            $this->getJson('/api/v1/patients?gender=female')->assertOk()->json('meta.total')
        );
        $this->assertSame(
            $data['gender']['male'],
            $this->getJson('/api/v1/patients?gender=male')->assertOk()->json('meta.total')
        );
        $this->assertSame(
            $data['gender']['not_recorded'],
            $this->getJson('/api/v1/patients?gender=not_recorded')->assertOk()->json('meta.total')
        );
    }

    public function test_role_restrictions_and_invalid_params_validation(): void
    {
        $this->makePatient();
        PatientInsightsService::clearCache();

        // Admin, Receptionist, Dentist -> 200
        foreach ([$this->admin, $this->receptionist, $this->dentist] as $actor) {
            Sanctum::actingAs($actor);
            $this->getJson('/api/v1/patients/insights?range=12m')->assertOk();
        }

        // Accountant -> 403
        Sanctum::actingAs($this->accountant);
        $this->getJson('/api/v1/patients/insights?range=12m')->assertForbidden();

        // Invalid params -> 422
        Sanctum::actingAs($this->admin);
        $this->getJson('/api/v1/patients/insights?range=invalid')->assertUnprocessable();
        $this->getJson('/api/v1/patients/insights?range=3m&granularity=daily')->assertUnprocessable();
    }
}
