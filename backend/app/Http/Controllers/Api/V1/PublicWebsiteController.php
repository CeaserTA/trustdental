<?php

namespace App\Http\Controllers\Api\V1;

use App\Models\AuditLog;
use App\Models\BookingRequest;
use App\Models\InsuranceProvider;
use App\Models\Service;
use App\Models\SiteMedia;
use App\Services\BookingAvailability;
use App\Services\WebsiteContent;
use Carbon\CarbonImmutable;
use Illuminate\Contracts\Cache\LockTimeoutException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;

class PublicWebsiteController
{
    private const INVALID = 'We couldn’t send your request. Check the form and try again.';

    public function __construct(private readonly WebsiteContent $content, private readonly BookingAvailability $availability) {}

    public function site(Request $request): JsonResponse
    {
        return $this->limited('site', $this->ipKey($request), 120, 60)
            ?? response()->json($this->content->publicPayload())->header('Cache-Control', 'no-store');
    }

    public function media(SiteMedia $media)
    {
        abort_unless(Storage::disk('public')->exists($media->stored_path), 404);
        return Storage::disk('public')->response($media->stored_path, null, [
            'Content-Type' => 'image/webp',
            'Cache-Control' => 'public, max-age=300',
        ]);
    }

    public function availability(Request $request): JsonResponse
    {
        if ($limited = $this->limited('availability', $this->ipKey($request), 60, 60)) {
            return $limited;
        }
        $data = $request->validate([
            'service_id' => 'required|integer|min:1',
            'dentist_id' => 'nullable|integer|min:1',
            'date' => 'required|date_format:Y-m-d',
        ]);
        $dentist = isset($data['dentist_id']) ? (int) $data['dentist_id'] : null;
        if (! $this->visibleService($data['service_id']) || ! $this->availability->dateAllowed($data['date'])
            || ($dentist !== null && ! $this->availability->publicDentist($dentist))) {
            return response()->json(['message' => 'Choose a valid service, dentist and date.'], 422);
        }
        return response()->json(['slots' => $this->availability->slots($data['date'], $dentist)])
            ->header('Cache-Control', 'no-store');
    }

    public function submit(Request $request): JsonResponse
    {
        $ip = $this->ipKey($request);
        if ($limited = $this->limited('submission', $ip, 5, 3600)) {
            return $limited;
        }
        if (is_string($request->input('website')) && trim($request->input('website')) !== '') {
            return $this->accepted($this->reference());
        }
        if (! $request->isJson() || strlen($request->getContent()) > 12000) {
            return $this->invalid();
        }
        foreach (['full_name', 'insurance_other', 'reason'] as $field) {
            if (is_string($request->input($field))) {
                $request->merge([$field => trim(strip_tags($request->input($field)))]);
            }
        }
        $rules = [
            'service_id' => 'required|integer|min:1',
            'preferred_dentist_id' => 'nullable|integer|min:1',
            'preferred_starts_at' => 'required|string|date_format:Y-m-d\TH:i:sP',
            'full_name' => 'required|string|max:120',
            'phone' => ['required', 'string', 'max:30', 'regex:/^[+\d\s().-]+$/'],
            'email' => 'nullable|email|max:254',
            'is_returning_patient' => 'required|in:yes,no,unsure',
            'insurance_provider_id' => 'nullable|integer|min:1|prohibits:insurance_other',
            'insurance_other' => 'nullable|string|max:100',
            'reason' => 'nullable|string|max:300',
            'consent_given' => 'required|accepted',
            'consent_text_version' => 'required|integer|min:1',
            'form_loaded_at' => ['required', 'string', 'regex:/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?Z$/D', 'date'],
            'turnstile_token' => 'required|string|max:2048',
            'website' => 'nullable|string|max:256',
        ];
        if (array_diff_key($request->all(), $rules)) {
            return $this->invalid();
        }
        $validator = validator($request->all(), $rules);
        if ($validator->fails()) {
            $errors = Arr::except($validator->errors()->toArray(), ['form_loaded_at', 'turnstile_token', 'website']);
            return $errors ? $this->invalid($errors) : $this->invalid();
        }
        $data = $validator->validated();
        if (CarbonImmutable::parse($data['form_loaded_at'])->gt(CarbonImmutable::now()->subSeconds(3))) {
            return $this->invalid();
        }

        $phone = preg_replace('/\D/', '', $data['phone']);
        if (preg_match('/^0[1-9]\d{8}$/D', $phone)) {
            $phone = '256'.substr($phone, 1);
        }
        if (! preg_match('/^256[1-9]\d{8}$/D', $phone)) {
            return $this->invalid(['phone' => ['Enter a valid Ugandan phone number.']]);
        }

        if (! $this->visibleService($data['service_id'])) {
            return $this->invalid(['service_id' => ['Choose an available service.']]);
        }
        $dentist = isset($data['preferred_dentist_id']) ? (int) $data['preferred_dentist_id'] : null;
        if ($dentist !== null && ! $this->availability->publicDentist($dentist)) {
            return $this->invalid(['preferred_dentist_id' => ['Choose an available dentist or Any dentist.']]);
        }
        if (isset($data['insurance_provider_id']) && ! InsuranceProvider::whereKey($data['insurance_provider_id'])
            ->where('is_active', true)->where('show_on_website', true)->exists()) {
            return $this->invalid(['insurance_provider_id' => ['Choose an available insurance option.']]);
        }

        $privacy = $this->content->settings()['privacy'];
        if ((int) $data['consent_text_version'] !== (int) $privacy['version'] || empty($privacy['consent_text']) || empty($privacy['body'])) {
            return $this->invalid(['consent_text_version' => ['The consent statement changed. Reload the page and read it again.']]);
        }
        $slot = CarbonImmutable::parse($data['preferred_starts_at'])->setTimezone(BookingAvailability::ZONE);
        if ($slot->lt(CarbonImmutable::now(BookingAvailability::ZONE))) {
            return $this->invalid(['preferred_starts_at' => ['This time has already passed. Please choose a later time.']]);
        }
        if (! $this->availability->dateAllowed($slot->toDateString())
            || ! in_array($slot->toIso8601String(), $this->availability->slots($slot->toDateString(), $dentist), true)) {
            return $this->invalid(['preferred_starts_at' => ['This time is no longer available. Choose another time.']]);
        }
        if (! $this->verified($data['turnstile_token'])) {
            return $this->invalid();
        }

        $key = $this->hash($phone);
        try {
            return Cache::lock('booking-phone-lock:'.$key, 15)->block(3, function () use ($data, $slot, $phone, $key, $ip, $request) {
                $bucket = 'booking-phone:'.$key;
                $recent = $this->recent($bucket, 86400);
                if (count($recent) >= 3) {
                    return $this->rateResponse($recent[0] + 86400 - now()->timestamp);
                }
                $reference = $this->reference();
                DB::transaction(function () use ($data, $slot, $phone, $ip, $reference, $request, $bucket, $recent) {
                    $booking = BookingRequest::create([
                        ...Arr::except($data, ['website', 'turnstile_token', 'form_loaded_at', 'consent_given']),
                        'phone' => '+'.$phone, 'preferred_starts_at' => $slot->toDateTimeString(),
                        'reference' => $reference, 'consent_given_at' => now(), 'ip_hash' => $ip,
                        'user_agent' => mb_substr($request->userAgent() ?? '', 0, 255),
                    ]);
                    AuditLog::create([
                        'action' => 'created', 'auditable_type' => 'BookingRequest', 'auditable_id' => $booking->id,
                        'new_values' => ['status' => 'new'], 'created_at' => now(),
                    ]);
                    abort_unless(Cache::put($bucket, [...$recent, now()->timestamp], 86400), 503, 'Please try again shortly.');
                });
                return $this->accepted($reference);
            });
        } catch (LockTimeoutException) {
            return response()->json(['message' => 'Please try again shortly.'], 503);
        }
    }

    private function verified(string $token): bool
    {
        if (! $secret = config('website.turnstile_secret')) {
            return false;
        }
        try {
            $result = Http::asForm()->connectTimeout(2)->timeout(5)->post(
                'https://challenges.cloudflare.com/turnstile/v0/siteverify',
                ['secret' => $secret, 'response' => $token],
            );
            return $result->successful() && $result->json('success') === true
                && (! app()->isProduction() || $result->json('hostname') === parse_url(config('website.origin'), PHP_URL_HOST));
        } catch (\Illuminate\Http\Client\ConnectionException) {
            return false;
        }
    }

    private function visibleService(int $id): bool
    {
        return Service::whereKey($id)
            ->where('item_type', Service::TYPE_SERVICE)
            ->where('is_active', true)
            ->where('show_on_website', true)
            ->exists();
    }

    private function recent(string $key, int $window): array
    {
        return array_values(array_filter(Cache::get($key, []), fn ($time) => $time > now()->timestamp - $window));
    }

    private function limited(string $scope, string $key, int $limit, int $window): ?JsonResponse
    {
        $bucket = "booking-rate:{$scope}:{$key}";
        try {
            return Cache::lock($bucket.':lock', 10)->block(3, function () use ($bucket, $limit, $window) {
                $recent = $this->recent($bucket, $window);
                if (count($recent) >= $limit) {
                    return $this->rateResponse($recent[0] + $window - now()->timestamp);
                }
                Cache::put($bucket, [...$recent, now()->timestamp], $window);
                return null;
            });
        } catch (LockTimeoutException) {
            return response()->json(['message' => 'Please try again shortly.'], 503);
        }
    }

    private function rateResponse(int $retry): JsonResponse
    {
        return response()->json(['message' => 'Too many requests. Please try again later.'], 429)
            ->header('Retry-After', max(1, $retry));
    }

    private function invalid(array $errors = []): JsonResponse
    {
        return response()->json(['message' => self::INVALID] + ($errors ? ['errors' => $errors] : []), 422);
    }

    private function ipKey(Request $request): string
    {
        return $this->hash($request->ip() ?? 'unknown');
    }

    private function hash(string $value): string
    {
        return hash_hmac('sha256', $value, config('app.key'));
    }

    private function reference(): string
    {
        return 'BR-'.random_int(100000000000, 999999999999);
    }

    private function accepted(string $reference): JsonResponse
    {
        return response()->json(['reference' => $reference], 201)->header('Cache-Control', 'no-store');
    }
}
