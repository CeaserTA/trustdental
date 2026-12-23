<?php

namespace App\Services;

use App\Enums\Role;
use App\Models\DentistProfile;
use App\Models\Faq;
use App\Models\InsuranceProvider;
use App\Models\Service;
use App\Models\Setting;
use App\Models\SiteMedia;
use App\Models\User;
use App\Models\WebsiteSetting;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

class WebsiteContent
{
    public const ICONS = ['check', 'shield', 'plus', 'clipboard', 'sun', 'align', 'heart', 'layers', 'calendar', 'clock', 'users'];
    public const CLINIC_FIELDS = ['clinic_name' => 'name', 'phone' => 'phone', 'address' => 'address'];

    public function seed(): array
    {
        return json_decode(file_get_contents(database_path('data/public-site.json')), true, flags: JSON_THROW_ON_ERROR);
    }

    public function defaults(): array
    {
        $seed = $this->seed();
        $clinic = Arr::except($seed['clinic'], ['logo_url', 'favicon_url', 'reception_image_url']);
        $clinic += ['whatsapp' => '', 'address_note' => '', 'social_links' => [], 'logo_media_id' => null,
            'favicon_media_id' => null, 'reception_media_id' => null];
        $clinic['map'] += ['latitude' => null, 'longitude' => null, 'directions_url' => ''];

        return [
            'clinic' => $clinic,
            'hours' => [
                'weekly' => array_map(fn ($day) => $day + ['closed' => false, 'opens' => '08:00', 'closes' => '17:00'], $seed['hours']['weekly']),
                'closed_dates' => $seed['hours']['closed_dates'],
            ],
            'hero' => Arr::only($seed['hero'], ['intro', 'emergency', 'highlights']) + [
                'headline' => '', 'image_media_id' => null, 'cta' => $seed['cta'],
                'booking_steps' => $seed['booking_steps'], 'insurance_intro' => $seed['insurance']['intro'],
            ],
            'privacy' => $seed['privacy_notice'] + ['consent_text' => $seed['consent']['text']],
            'search_settings' => $seed['search_settings'],
        ];
    }

    public function settings(): array
    {
        return array_replace($this->defaults(), WebsiteSetting::all()->pluck('value', 'key')->all());
    }

    public function catalogs(): array
    {
        $profiles = DentistProfile::all()->keyBy('user_id');
        return [
            'services' => Service::where('item_type', Service::TYPE_SERVICE)
                ->orderBy('website_order')
                ->orderBy('id')
                ->get()
                ->map(fn (Service $row) => [
                    'id' => $row->id, 'name' => $row->name, 'is_active' => $row->is_active,
                    'public_name' => $row->public_name ?? $row->name, 'public_description' => $row->public_description ?? '',
                    'icon' => $row->icon, 'show_on_website' => (bool) $row->show_on_website, 'website_order' => (int) $row->website_order,
                ])->all(),
            'dentists' => User::where('role', Role::Dentist->value)->orderBy('id')->get()->map(function (User $user) use ($profiles) {
                $profile = $profiles->get($user->id);
                return [
                    'id' => $user->id, 'name' => $user->name, 'is_active' => $user->is_active,
                    'specialty' => $profile?->specialty ?? '', 'public_bio' => $profile?->public_bio ?? '',
                    'photo_media_id' => $profile?->photo_media_id,
                    'show_on_website' => $profile?->show_on_website ?? true, 'website_order' => $profile?->display_order ?? 0,
                ];
            })->all(),
            'insurance-providers' => InsuranceProvider::orderBy('website_order')->orderBy('id')->get()->map(fn (InsuranceProvider $row) => [
                'id' => $row->id, 'name' => $row->name, 'is_active' => $row->is_active, 'logo_media_id' => $row->logo_media_id,
                'show_on_website' => (bool) $row->show_on_website, 'website_order' => (int) $row->website_order,
            ])->all(),
        ];
    }

    public function mediaData(SiteMedia $media): array
    {
        return $media->only(['id', 'original_name', 'mime_type', 'size', 'width', 'height', 'alt_text'])
            + ['url' => route('website.media', $media)];
    }

    public function publicPayload(): array
    {
        $settings = $this->settings();
        $catalogs = $this->catalogs();
        $media = SiteMedia::all()->keyBy('id');
        $seed = $this->seed();
        $image = function (?int $id, string $key) use ($media): array {
            $item = $media->get($id);
            return [$key.'_url' => $item ? route('website.media', $item) : null, $key.'_alt' => $item?->alt_text];
        };
        $visible = fn (string $key) => collect($catalogs[$key])->filter(fn ($row) => $row['is_active'] && $row['show_on_website'])
            ->sortBy('website_order')->values();

        $clinic = $settings['clinic'];
        $shared = Setting::whereIn('key', array_keys(self::CLINIC_FIELDS))->pluck('value', 'key');
        foreach (self::CLINIC_FIELDS as $key => $field) {
            if ($shared->has($key)) {
                $clinic[$field] = $shared->get($key);
            }
        }
        if ($clinic['address'] !== $seed['clinic']['address']
            && $clinic['map']['directions_url'] === $seed['clinic']['map']['directions_url']) {
            $clinic['map']['directions_url'] = '';
        }
        $hero = $settings['hero'];
        $heroImage = $hero['image_media_id'] ? $image($hero['image_media_id'], 'image') : Arr::only($seed['hero'], ['image_url', 'image_alt']);

        return [
            'clinic' => Arr::except($clinic, ['logo_media_id', 'favicon_media_id', 'reception_media_id'])
                + $image($clinic['logo_media_id'], 'logo') + $image($clinic['favicon_media_id'], 'favicon')
                + $image($clinic['reception_media_id'], 'reception_image'),
            'hours' => $settings['hours'],
            'hero' => Arr::only($hero, ['headline', 'intro', 'emergency', 'highlights'])
                + $heroImage + Arr::only($seed['hero'], ['second_image_url', 'second_image_alt', 'badge_text']),
            'photo_credits' => array_values(array_filter($seed['photo_credits'] ?? [],
                fn ($credit) => ! $hero['image_media_id'] || $credit['label'] !== 'Main photo')),
            'cta' => $hero['cta'],
            'booking_steps' => $hero['booking_steps'],
            'insurance' => ['intro' => $hero['insurance_intro']],
            'services' => $visible('services')->map(fn ($row) => [
                'id' => $row['id'], 'name' => $row['public_name'], 'public_description' => $row['public_description'],
                'icon' => $row['icon'], 'website_order' => $row['website_order'],
            ])->all(),
            'dentists' => $visible('dentists')->map(fn ($row) => [
                'id' => $row['id'], 'name' => $row['name'], 'specialty' => $row['specialty'], 'public_bio' => $row['public_bio'],
                'display_order' => $row['website_order'],
            ] + $image($row['photo_media_id'], 'photo'))->all(),
            'insurance_partners' => $visible('insurance-providers')->map(fn ($row) => [
                'id' => $row['id'], 'name' => $row['name'], 'order' => $row['website_order'],
            ] + $image($row['logo_media_id'], 'logo'))->all(),
            'faqs' => Faq::where('is_visible', true)->orderBy('display_order')->orderBy('id')->get(['question', 'answer', 'display_order']),
            'privacy_notice' => Arr::only($settings['privacy'], ['version', 'body']),
            'consent' => ['version' => $settings['privacy']['version'], 'text' => $settings['privacy']['consent_text']],
            'search_settings' => $settings['search_settings'],
        ];
    }

    public function revalidate(): void
    {
        $url = config('website.revalidation_url');
        $secret = config('website.revalidation_secret');
        if (! $url || ! $secret) {
            if (app()->isProduction()) {
                Log::warning('Website revalidation is missing its URL or shared secret.');
            }
            return;
        }

        try {
            $response = Http::withToken($secret)->withoutRedirecting()->connectTimeout(2)->timeout(5)->post($url);
            if (! $response->successful()) {
                Log::warning('Website revalidation was rejected.', ['status' => $response->status()]);
            }
        } catch (\Exception) {
            Log::warning('Website revalidation could not be delivered.');
        }
    }
}
