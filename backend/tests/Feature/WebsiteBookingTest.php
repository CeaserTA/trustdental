<?php

namespace Tests\Feature;

use App\Enums\Role;
use App\Models\Appointment;
use App\Models\BookingRequest;
use App\Models\InsuranceProvider;
use App\Models\Patient;
use App\Models\Service;
use App\Models\User;
use Carbon\CarbonImmutable;
use Database\Seeders\WebsiteContentSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class WebsiteBookingTest extends TestCase
{
    use RefreshDatabase;

    private const PUBLIC_API = '/api/v1/public';
    private const STAFF_API = '/api/v1/booking-requests';
    private const ADMIN_API = '/api/v1/website';
    private const SLOT = '2027-01-05T09:00:00+03:00';
    private Service $service;
    private User $dentist;

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo(CarbonImmutable::parse('2027-01-04T13:00:00+03:00'));
        $this->service = Service::create(['code' => 'TEST-W4', 'name' => 'Consultation', 'category' => 'Consultation', 'default_price' => 30000]);
        $this->dentist = $this->staff(Role::Dentist);
        $this->seed(WebsiteContentSeeder::class);
        config(['website.turnstile_secret' => 'local-test-key']);
        Http::fake(['challenges.cloudflare.com/*' => Http::response(['success' => true])]);
    }

    private function staff(Role $role): User
    {
        return User::factory()->create(['role' => $role, 'is_active' => true]);
    }

    private function patient(): Patient
    {
        return Patient::create([
            'patient_number' => 'TD-000099', 'first_name' => 'Pat', 'last_name' => 'Review',
            'phone' => '0772 999 900', 'gender' => 'other', 'date_of_birth' => '1980-06-01',
            'registered_by' => $this->dentist->id,
        ]);
    }

    private function payload(array $changes = []): array
    {
        return $changes + [
            'full_name' => 'Pat Review', 'phone' => '0772 999 900', 'service_id' => $this->service->id,
            'preferred_dentist_id' => $this->dentist->id, 'preferred_starts_at' => self::SLOT,
            'is_returning_patient' => 'unsure', 'consent_given' => true, 'consent_text_version' => 1,
            'form_loaded_at' => now()->subSeconds(10)->toISOString(), 'turnstile_token' => 'test-token',
            'website' => '',
        ];
    }

    public function test_public_site_and_submission_are_stateless_and_do_not_disclose_patient_matches(): void
    {
        $this->patient();
        $headers = ['Origin' => config('website.origin')];
        $this->getJson(self::PUBLIC_API.'/site', $headers)->assertOk()
            ->assertHeader('Access-Control-Allow-Origin', config('website.origin'))
            ->assertHeaderMissing('Access-Control-Allow-Credentials')->assertHeaderMissing('Set-Cookie')
            ->assertJsonMissingPath('services.0.default_price')->assertJsonMissingPath('dentists.0.email')
            ->assertJsonMissingPath('patients')->assertJsonMissingPath('appointments')
            ->assertDontSee('0772 999 900');
        $first = $this->postJson(self::PUBLIC_API.'/booking-requests', $this->payload(), $headers);
        $second = $this->postJson(self::PUBLIC_API.'/booking-requests', $this->payload(['phone' => '0772 999 901']), $headers);
        foreach ([$first, $second] as $response) {
            $response->assertCreated()->assertHeaderMissing('Set-Cookie');
            $this->assertSame(['reference'], array_keys($response->json()));
            $this->assertMatchesRegularExpression('/^BR-\d{12}$/', $response->json('reference'));
        }
        $this->assertDatabaseHas('booking_requests', ['phone' => '+256772999900', 'status' => 'new']);
        $this->assertDatabaseHas('audit_logs', ['auditable_type' => 'BookingRequest', 'ip_address' => null]);
        $this->getJson(self::PUBLIC_API.'/site', ['Origin' => 'https://unrelated.example'])->assertForbidden();
        $this->getJson(self::PUBLIC_API.'/patients')->assertNotFound();
    }

    public function test_honeypot_fast_submissions_and_failed_captcha_do_not_create_requests(): void
    {
        $this->postJson(self::PUBLIC_API.'/booking-requests', ['website' => 'filled'])->assertCreated();
        Http::assertNothingSent();
        $fast = $this->postJson(self::PUBLIC_API.'/booking-requests', $this->payload(['form_loaded_at' => now()->toISOString()]))->assertUnprocessable();
        Http::assertNothingSent();
        Http::swap(new \Illuminate\Http\Client\Factory);
        Http::fake(['challenges.cloudflare.com/*' => Http::response(['success' => false])]);
        $captcha = $this->postJson(self::PUBLIC_API.'/booking-requests', $this->payload())->assertUnprocessable();
        $this->assertSame($fast->json(), $captcha->json());
        $this->assertDatabaseCount('booking_requests', 0);
    }

    public function test_limits_apply_to_normalized_phone_and_to_each_ip_window(): void
    {
        config(['cache.default' => 'database']);
        foreach (['0772 999 900', '+256 772 999 900', '256772999900'] as $phone) {
            $this->postJson(self::PUBLIC_API.'/booking-requests', $this->payload(['phone' => $phone]))->assertCreated();
        }
        $this->postJson(self::PUBLIC_API.'/booking-requests', $this->payload())->assertTooManyRequests()->assertHeader('Retry-After', '86400');
        $this->postJson(self::PUBLIC_API.'/booking-requests', $this->payload(['phone' => '0772 999 901']))->assertCreated();
        $this->postJson(self::PUBLIC_API.'/booking-requests', $this->payload(['phone' => '0772 999 902']))->assertTooManyRequests()->assertHeader('Retry-After', '3600');
        for ($i = 0; $i < 60; $i++) {
            $this->getJson(self::PUBLIC_API.'/availability?service_id='.$this->service->id.'&date=2027-01-05')->assertOk();
        }
        $this->getJson(self::PUBLIC_API.'/availability?service_id='.$this->service->id.'&date=2027-01-05')->assertTooManyRequests();
    }

    public function test_availability_excludes_confirmed_appointments_and_respects_closed_days(): void
    {
        $patient = $this->patient();
        $this->createAppointment($patient);
        BookingRequest::factory()->create(['service_id' => $this->service->id, 'preferred_starts_at' => '2027-01-05 10:00:00']);
        $path = self::PUBLIC_API.'/availability?service_id='.$this->service->id.'&dentist_id='.$this->dentist->id.'&date=';
        $slots = $this->getJson($path.'2027-01-05')->assertOk()->json('slots');
        $this->assertNotContains(self::SLOT, $slots);
        $this->assertContains('2027-01-05T10:00:00+03:00', $slots);
        $this->assertNotContains('2027-01-05T13:00:00+03:00', $slots);
        $this->getJson($path.'2027-01-04')->assertOk();
        $this->getJson($path.'2027-01-10')->assertExactJson(['slots' => []]);
        $this->getJson($path.'2027-04-05')->assertUnprocessable();
    }

    private function createAppointment(Patient $patient): void
    {
        Appointment::create([
            'patient_id' => $patient->id, 'dentist_id' => $this->dentist->id, 'starts_at' => '2027-01-05 09:00:00',
            'ends_at' => '2027-01-05 09:30:00', 'status' => 'confirmed', 'created_by' => $this->dentist->id, 'reason' => 'Existing visit',
        ]);
    }

    public function test_staff_confirmation_matches_patients_rechecks_conflicts_and_minimizes_request_data(): void
    {
        $patient = $this->patient();
        $provider = InsuranceProvider::create(['name' => 'Test insurer', 'contact' => '+256772555555']);
        $ref = $this->postJson(self::PUBLIC_API.'/booking-requests', $this->payload(['insurance_provider_id' => $provider->id]))
            ->assertCreated()->json('reference');
        $row = BookingRequest::where('reference', $ref)->firstOrFail();
        $path = self::STAFF_API.'/'.$row->id;
        $this->actingAs($this->staff(Role::Receptionist), 'sanctum');
        $this->getJson($path)->assertOk()->assertJsonPath('data.possible_patients.0.id', $patient->id);
        $this->createAppointment($patient);
        $input = ['patient_id' => $patient->id, 'dentist_id' => $this->dentist->id, 'starts_at' => self::SLOT];
        $this->postJson($path.'/confirm', $input)->assertConflict();
        $this->assertDatabaseHas('booking_requests', ['id' => $row->id, 'status' => 'new', 'appointment_id' => null]);
        $this->assertDatabaseCount('appointments', 1);
        $input['starts_at'] = '2027-01-05T10:00:00+03:00';
        $confirmed = $this->postJson($path.'/confirm', $input)->assertOk()
            ->assertJsonPath('data.status', 'confirmed')->assertJsonPath('data.confirmed_starts_at', $input['starts_at'])
            ->json('data');
        $this->assertDatabaseHas('appointments', ['id' => $confirmed['appointment_id'], 'status' => 'confirmed', 'starts_at' => '2027-01-05 10:00:00']);
        $this->assertDatabaseMissing('patient_insurances', ['patient_id' => $patient->id, 'insurance_provider_id' => $provider->id]);
        $this->assertDatabaseHas('booking_requests', ['id' => $row->id, 'phone' => null, 'ip_hash' => null, 'patient_id' => $patient->id, 'insurance_provider_id' => $provider->id]);
        $this->postJson($path.'/confirm', $input)->assertConflict();
    }

    public function test_staff_can_create_a_patient_and_see_the_appointment_at_the_expected_calendar_time(): void
    {
        $reference = $this->postJson(self::PUBLIC_API.'/booking-requests', $this->payload())
            ->assertCreated()->json('reference');
        $booking = BookingRequest::where('reference', $reference)->firstOrFail();
        $this->actingAs($this->staff(Role::Receptionist), 'sanctum');
        $confirmed = $this->postJson(self::STAFF_API.'/'.$booking->id.'/confirm', [
            'starts_at' => self::SLOT, 'dentist_id' => $this->dentist->id,
            'new_patient' => [
                'first_name' => 'Pat', 'last_name' => 'Review', 'date_of_birth' => '1980-06-01', 'gender' => 'other',
            ],
        ])->assertOk()->json('data');
        $this->assertDatabaseHas('patients', ['id' => $confirmed['patient_id'], 'phone' => '+256772999900']);
        $this->getJson('/api/v1/appointments/'.$confirmed['appointment_id'])->assertOk()
            ->assertJsonPath('data.starts_at', self::SLOT);
    }

    public function test_staff_roles_and_retention(): void
    {
        $new = BookingRequest::factory()->create(['created_at' => now()->subDays(8)]);
        $old = BookingRequest::factory()->create(['status' => 'declined', 'handled_at' => now()->subDays(91)]);
        $this->getJson(self::STAFF_API)->assertUnauthorized();
        foreach ([Role::Dentist, Role::Receptionist, Role::Accountant, Role::Admin] as $role) {
            $this->actingAs($this->staff($role), 'sanctum');
            $canAccessBookings = in_array($role, [Role::Admin, Role::Receptionist], true);
            $this->getJson(self::STAFF_API)->assertStatus($canAccessBookings ? 200 : 403);
            $this->getJson(self::STAFF_API.'/'.$new->id)->assertStatus($canAccessBookings ? 200 : 403);
            $this->getJson(self::ADMIN_API.'/settings')->assertStatus($role === Role::Admin ? 200 : 403);
            if (! $canAccessBookings) {
                $this->postJson(self::STAFF_API.'/'.$new->id.'/spam')->assertForbidden();
            }
        }
        $this->artisan('clinic:booking-retention')->assertSuccessful();
        $this->assertDatabaseHas('booking_requests', ['id' => $new->id, 'status' => 'expired']);
        $this->assertDatabaseMissing('booking_requests', ['id' => $old->id]);
        $this->assertDatabaseHas('audit_logs', ['auditable_type' => 'BookingRequest', 'auditable_id' => $old->id, 'action' => 'deleted']);
    }

    public function test_content_edits_publish_and_revalidation_failure_does_not_undo_them(): void
    {
        $this->actingAs($this->staff(Role::Admin), 'sanctum');
        $settings = $this->getJson(self::ADMIN_API.'/settings')->assertOk()->json('data');
        config(['website.revalidation_url' => 'https://site.example/api/revalidate', 'website.revalidation_secret' => 'test-hook-key']);
        Http::fake(['site.example/*' => Http::response([], 503)]);
        $clinic = $settings['clinic'];
        $clinic['tagline'] = 'Updated tagline';
        $this->putJson(self::ADMIN_API.'/settings', ['section' => 'clinic', 'values' => $clinic])->assertOk();
        Http::assertSent(fn ($request) => $request->url() === 'https://site.example/api/revalidate'
            && $request->hasHeader('Authorization', 'Bearer test-hook-key'));
        $privacy = $settings['privacy'];
        $privacy['consent_text'] = 'I agree to be contacted.';
        $this->putJson(self::ADMIN_API.'/settings', ['section' => 'privacy', 'values' => $privacy])->assertOk();
        $this->putJson(self::ADMIN_API.'/settings', ['section' => 'privacy', 'values' => $privacy])->assertConflict();
        $this->getJson(self::PUBLIC_API.'/site')->assertJsonPath('clinic.tagline', 'Updated tagline')->assertJsonPath('consent.version', 2);
    }

    public function test_public_contact_details_follow_clinic_settings_and_website_editors_cannot_override_them(): void
    {
        $this->actingAs($this->staff(Role::Admin), 'sanctum');
        config(['website.revalidation_url' => 'https://site.example/api/revalidate', 'website.revalidation_secret' => 'test-hook-key']);
        Http::fake(['site.example/*' => Http::response(['revalidated' => true])]);
        $this->putJson('/api/v1/settings', [
            'clinic_name' => 'Updated clinic', 'phone' => '+256772100200', 'address' => 'Updated address',
        ])->assertOk();
        Http::assertSent(fn ($request) => $request->url() === 'https://site.example/api/revalidate'
            && $request->hasHeader('Authorization', 'Bearer test-hook-key'));

        $clinic = $this->getJson(self::ADMIN_API.'/settings')->assertOk()->json('data.clinic');
        $this->putJson(self::ADMIN_API.'/settings', ['section' => 'clinic', 'values' => array_replace($clinic, [
            'name' => 'Old website name', 'phone' => '+256772100201', 'address' => 'Old website address', 'tagline' => 'Public tagline',
        ])])->assertOk();
        $this->getJson(self::PUBLIC_API.'/site')->assertOk()->assertHeader('Cache-Control', 'no-store, private')
            ->assertJsonPath('clinic.name', 'Updated clinic')->assertJsonPath('clinic.phone', '+256772100200')
            ->assertJsonPath('clinic.address', 'Updated address')->assertJsonPath('clinic.tagline', 'Public tagline')
            ->assertJsonPath('clinic.map.directions_url', '');
    }

    public function test_dentist_upload_attaches_and_publishes_the_photo_without_overwriting_the_profile(): void
    {
        Storage::fake('public');
        $this->actingAs($this->staff(Role::Admin), 'sanctum');
        $this->putJson(self::ADMIN_API.'/dentists/'.$this->dentist->id, [
            'specialty' => 'Orthodontics', 'public_bio' => 'Profile bio', 'website_order' => 5,
            'show_on_website' => true, 'photo_media_id' => null,
        ])->assertOk();
        $media = $this->post(self::ADMIN_API.'/media', [
            'file' => UploadedFile::fake()->image('dentist.png', 400, 500),
            'alt_text' => 'Dentist portrait', 'dentist_id' => $this->dentist->id,
        ], ['Accept' => 'application/json'])->assertCreated()->json('data');

        $this->assertDatabaseHas('dentist_profiles', [
            'user_id' => $this->dentist->id, 'photo_media_id' => $media['id'], 'specialty' => 'Orthodontics',
            'public_bio' => 'Profile bio', 'display_order' => 5,
        ]);
        $this->getJson(self::ADMIN_API.'/settings')->assertJsonPath('data.catalogs.dentists.0.photo_media_id', $media['id']);
        $this->getJson(self::PUBLIC_API.'/site')->assertJsonPath('dentists.0.photo_url', $media['url'])
            ->assertJsonPath('dentists.0.photo_alt', 'Dentist portrait');
        $this->get($media['url'])->assertOk()->assertHeader('Content-Type', 'image/webp');
    }

    public function test_media_upload_is_optimized_and_deletion_clears_website_references(): void
    {
        Storage::fake('public');
        $this->actingAs($this->staff(Role::Admin), 'sanctum');
        $row = $this->post(self::ADMIN_API.'/media', [
            'file' => UploadedFile::fake()->image('hero.png', 1600, 800), 'alt_text' => 'Clinic reception',
        ], ['Accept' => 'application/json'])->assertCreated()->assertJsonPath('data.width', 1280)
            ->assertJsonPath('data.mime_type', 'image/webp')->json('data');
        $hero = $this->getJson(self::ADMIN_API.'/settings')->json('data.hero');
        $hero['image_media_id'] = $row['id'];
        $this->putJson(self::ADMIN_API.'/settings', ['section' => 'hero', 'values' => $hero])->assertOk();
        $this->getJson(self::PUBLIC_API.'/site')->assertJsonPath('hero.image_alt', 'Clinic reception');
        $this->get(self::PUBLIC_API.'/media/'.$row['id'])->assertOk()->assertHeader('Content-Type', 'image/webp');
        $this->deleteJson(self::ADMIN_API.'/media/'.$row['id'])->assertNoContent();
        $this->getJson(self::ADMIN_API.'/settings')->assertJsonPath('data.hero.image_media_id', null);
        $this->get(self::PUBLIC_API.'/media/'.$row['id'])->assertNotFound();
        $this->assertSame([], Storage::disk('public')->allFiles());
    }
}
