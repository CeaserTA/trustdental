<?php

namespace App\Http\Controllers\Api\V1;

use App\Enums\Role;
use App\Models\AuditLog;
use App\Models\DentistProfile;
use App\Models\Faq;
use App\Models\InsuranceProvider;
use App\Models\Service;
use App\Models\SiteMedia;
use App\Models\User;
use App\Models\WebsiteSetting;
use App\Services\WebsiteContent;
use Illuminate\Http\Request;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class WebsiteAdminController
{
    public function __construct(private readonly WebsiteContent $content) {}

    public function settings()
    {
        return $this->data($this->content->settings() + ['catalogs' => $this->content->catalogs()]);
    }

    public function saveSettings(Request $request)
    {
        $section = $request->validate(['section' => ['required', Rule::in(array_keys($this->content->defaults()))]])['section'];

        return $this->write(function () use ($request, $section) {
            $rules = $this->settingsRules($section);
            $allowed = array_unique(array_map(fn ($field) => explode('.', $field)[0], array_keys($rules)));
            $data = $request->validate(['values' => 'required|array:'.implode(',', $allowed)] + $this->nest($rules))['values'];
            $row = WebsiteSetting::firstOrNew(['key' => $section]);
            $before = $row->value ?? $this->content->defaults()[$section];
            if ($section === 'clinic') {
                // Preserve older website contact values as a fallback for unset clinic settings.
                $fields = array_values(WebsiteContent::CLINIC_FIELDS);
                $data = Arr::except($data, $fields) + Arr::only($before, $fields);
            }
            if ($section === 'privacy') {
                abort_if((int) $data['version'] !== (int) $before['version'], 409, 'The notice was updated elsewhere. Reload it before editing.');
                if ($data['body'] !== $before['body'] || $data['consent_text'] !== $before['consent_text']) {
                    $data['version'] = $before['version'] + 1;
                }
            }
            if ($section === 'hours') {
                foreach ($data['weekly'] as $day) {
                    if (! $day['closed'] && $day['opens'] >= $day['closes']) {
                        throw ValidationException::withMessages(['values.weekly' => 'Closing time must be after opening time.']);
                    }
                }
                $data['closed_dates'] = array_values(array_unique($data['closed_dates']));
                sort($data['closed_dates']);
            }
            if ($section === 'clinic' && (($data['map']['latitude'] === null) !== ($data['map']['longitude'] === null))) {
                throw ValidationException::withMessages(['values.map' => 'Enter both map coordinates or leave both empty.']);
            }

            $row->fill(['value' => $data, 'updated_by' => $request->user()->id])->save();
            if ($before !== $data) {
                AuditLog::record('updated', 'WebsiteSetting', $row->id, [$section => $before], [$section => $data]);
            }
            return $this->settings();
        });
    }

    public function service(Request $request, Service $service)
    {
        if (($service->item_type ?? Service::TYPE_SERVICE) !== Service::TYPE_SERVICE) {
            return response()->json([
                'message' => 'Only clinical services can be published on the public website.',
            ], 422);
        }

        return $this->write(function () use ($request, $service) {
            $values = $request->validate($this->visibilityRules() + [
                'public_name' => 'required|string|max:200',
                'public_description' => 'present|nullable|string|max:2000',
                'icon' => ['required', Rule::in(WebsiteContent::ICONS)],
            ]);
            $service->forceFill($values)->save();
            return $this->catalogData('services', $service->id);
        });
    }

    public function dentist(Request $request, User $dentist)
    {
        abort_unless($dentist->role === Role::Dentist, 404);
        return $this->write(function () use ($request, $dentist) {
            $values = $request->validate($this->visibilityRules() + [
                'specialty' => 'present|nullable|string|max:200',
                'public_bio' => 'present|nullable|string|max:2000',
                'photo_media_id' => $this->mediaRule(),
            ]);
            $values['specialty'] ??= '';
            $values['display_order'] = $values['website_order'];
            unset($values['website_order']);
            DentistProfile::updateOrCreate(['user_id' => $dentist->id], $values);
            return $this->catalogData('dentists', $dentist->id);
        });
    }

    public function insurer(Request $request, InsuranceProvider $provider)
    {
        return $this->write(function () use ($request, $provider) {
            $provider->forceFill($request->validate($this->visibilityRules() + ['logo_media_id' => $this->mediaRule()]))->save();
            return $this->catalogData('insurance-providers', $provider->id);
        });
    }

    public function faqs()
    {
        return $this->data(Faq::orderBy('display_order')->orderBy('id')->get());
    }

    public function createFaq(Request $request)
    {
        $data = $this->validateFaq($request);
        return $this->write(fn () => $this->data(Faq::create($data + ['display_order' => 1 + Faq::max('display_order')]), 201));
    }

    public function editFaq(Request $request, Faq $faq)
    {
        $data = $this->validateFaq($request);
        return $this->write(function () use ($data, $faq) {
            $faq = Faq::findOrFail($faq->id);
            $faq->update($data);
            return $this->data($faq);
        });
    }

    public function deleteFaq(Faq $faq)
    {
        return $this->write(function () use ($faq) {
            Faq::findOrFail($faq->id)->delete();
            return response()->noContent();
        });
    }

    public function reorderFaqs(Request $request)
    {
        $ids = $request->validate(['ids' => 'present|array|list', 'ids.*' => 'required|integer|min:1|distinct'])['ids'];
        return $this->write(function () use ($ids) {
            $rows = Faq::orderBy('display_order')->orderBy('id')->get()->keyBy('id');
            abort_if(count($ids) !== $rows->count() || array_diff($ids, $rows->keys()->all()), 422, 'The FAQ list changed. Reload and try again.');
            foreach ($ids as $index => $id) {
                $rows->get($id)->update(['display_order' => $index + 1]);
            }
            return $this->faqs();
        });
    }

    public function media()
    {
        return $this->data(SiteMedia::latest('id')->get()->map(fn (SiteMedia $row) => $this->content->mediaData($row)));
    }

    public function upload(Request $request)
    {
        $data = $request->validate([
            'file' => 'required|image|mimes:jpg,jpeg,png,webp|max:5120',
            'alt_text' => 'required|string|max:200',
            'dentist_id' => ['sometimes', 'required', 'integer', Rule::exists('users', 'id')->where('role', Role::Dentist->value)],
        ]);
        $file = $data['file'];
        $path = 'website/'.Str::uuid().'.webp';
        abort_unless(function_exists('imagewebp'), 503, 'Image processing is unavailable.');
        $info = @getimagesize($file->getRealPath());
        if (! $info || $info[0] < 1 || $info[1] < 1 || $info[0] * $info[1] > 20_000_000) {
            throw ValidationException::withMessages(['file' => 'Choose a readable image under 20 megapixels.']);
        }
        $image = @imagecreatefromstring(file_get_contents($file->getRealPath()));
        if (! $image) {
            throw ValidationException::withMessages(['file' => 'The selected image could not be read.']);
        }
        $ratio = min(1, 1280 / max($info[0], $info[1]));
        $width = max(1, (int) round($info[0] * $ratio));
        $height = max(1, (int) round($info[1] * $ratio));
        $scaled = imagescale($image, $width, $height);
        abort_unless($scaled, 422, 'The selected image could not be resized.');
        imagealphablending($scaled, false);
        imagesavealpha($scaled, true);
        ob_start();
        try {
            $encoded = imagewebp($scaled, null, 78);
            $bytes = ob_get_contents();
        } finally {
            ob_end_clean();
        }
        $disk = Storage::disk('public');
        abort_unless($encoded && $bytes && $disk->put($path, $bytes), 503, 'The image could not be saved.');

        try {
            return $this->write(function () use ($request, $data, $file, $path, $bytes, $width, $height) {
                $media = SiteMedia::create([
                    'original_name' => Str::limit(basename(str_replace('\\', '/', $file->getClientOriginalName())), 200, ''),
                    'stored_path' => $path, 'mime_type' => 'image/webp', 'size' => strlen($bytes),
                    'width' => $width, 'height' => $height, 'alt_text' => $data['alt_text'],
                    'uploaded_by' => $request->user()->id,
                ]);
                if (isset($data['dentist_id'])) {
                    $dentist = User::where('role', Role::Dentist->value)->lockForUpdate()->findOrFail($data['dentist_id']);
                    DentistProfile::updateOrCreate(['user_id' => $dentist->id], ['photo_media_id' => $media->id]);
                }
                return $this->data($this->content->mediaData($media), 201);
            });
        } catch (\Throwable $e) {
            $disk->delete($path);
            throw $e;
        }
    }

    public function editMedia(Request $request, SiteMedia $media)
    {
        $data = $request->validate(['alt_text' => 'required|string|max:200']);
        return $this->write(function () use ($media, $data) {
            $media = SiteMedia::findOrFail($media->id);
            $media->update($data);
            return $this->data($this->content->mediaData($media));
        });
    }

    public function deleteMedia(SiteMedia $media)
    {
        $response = $this->write(function () use ($media) {
            $current = SiteMedia::findOrFail($media->id);
            $fields = ['clinic' => ['logo_media_id', 'favicon_media_id', 'reception_media_id'], 'hero' => ['image_media_id']];
            foreach (WebsiteSetting::whereIn('key', array_keys($fields))->get() as $setting) {
                $before = $value = $setting->value;
                foreach ($fields[$setting->key] as $field) {
                    if (($value[$field] ?? null) === $current->id) {
                        $value[$field] = null;
                    }
                }
                if ($before !== $value) {
                    $setting->update(['value' => $value, 'updated_by' => auth()->id()]);
                    AuditLog::record('updated', 'WebsiteSetting', $setting->id, [$setting->key => $before], [$setting->key => $value]);
                }
            }
            foreach (DentistProfile::where('photo_media_id', $current->id)->get() as $profile) {
                $profile->update(['photo_media_id' => null]);
            }
            foreach (InsuranceProvider::where('logo_media_id', $current->id)->get() as $provider) {
                $provider->forceFill(['logo_media_id' => null])->save();
            }
            $current->delete();
            return response()->noContent();
        });
        Storage::disk('public')->delete($media->stored_path);
        return $response;
    }

    private function write(callable $action)
    {
        $response = DB::transaction(function () use ($action) {
            $defaults = $this->content->defaults();
            DB::table('website_settings')->insertOrIgnore(['key' => 'clinic', 'value' => json_encode($defaults['clinic'], JSON_THROW_ON_ERROR)]);
            WebsiteSetting::where('key', 'clinic')->lockForUpdate()->firstOrFail();
            return $action();
        }, 3);
        $this->content->revalidate();
        return $response;
    }

    private function data(mixed $data, int $status = 200)
    {
        return response()->json(['data' => $data], $status);
    }

    private function catalogData(string $group, int $id)
    {
        return $this->data(collect($this->content->catalogs()[$group])->firstWhere('id', $id));
    }

    private function validateFaq(Request $request): array
    {
        return $request->validate(['question' => 'required|string|max:200', 'answer' => 'required|string|max:2000', 'is_visible' => 'required|boolean']);
    }

    private function visibilityRules(): array
    {
        return ['show_on_website' => 'required|boolean', 'website_order' => 'required|integer|between:0,9999'];
    }

    private function mediaRule(): string
    {
        return 'present|nullable|integer|exists:site_media,id';
    }

    private function nest(array $rules): array
    {
        return array_combine(array_map(fn ($key) => 'values.'.$key, array_keys($rules)), array_values($rules));
    }

    private function settingsRules(string $section): array
    {
        $optional = 'present|string|max:200';
        $text = 'present|string|max:2000';
        $image = $this->mediaRule();
        $search = [];
        foreach (['home', 'booking', 'booking_received', 'privacy', 'not_found'] as $page) {
            $search[$page] = 'required|array:title,description';
            $search[$page.'.title'] = 'present|string|max:120';
            $search[$page.'.description'] = 'present|string|max:300';
        }
        return match ($section) {
            'clinic' => [
                'name' => 'sometimes|string|max:255', 'tagline' => $optional, 'phone' => 'sometimes|string|max:30',
                'whatsapp' => $optional, 'email' => 'present|email|max:200',
                'address' => 'sometimes|string|max:500', 'address_note' => $optional,
                'map' => 'required|array:latitude,longitude,directions_url',
                'map.latitude' => 'present|nullable|numeric|between:-90,90',
                'map.longitude' => 'present|nullable|numeric|between:-180,180',
                'map.directions_url' => 'present|url:https|max:500',
                'social_links' => 'present|array|list|max:10', 'social_links.*' => 'array:label,url',
                'social_links.*.label' => 'required|string|max:200', 'social_links.*.url' => 'required|url:https|max:500',
                'logo_media_id' => $image, 'favicon_media_id' => $image, 'reception_media_id' => $image,
            ],
            'hours' => [
                'weekly' => 'required|array|list|size:7', 'weekly.*' => 'array:day,closed,opens,closes',
                'weekly.*.day' => 'required|integer|between:0,6|distinct', 'weekly.*.closed' => 'required|boolean',
                'weekly.*.opens' => 'required|date_format:H:i', 'weekly.*.closes' => 'required|date_format:H:i',
                'closed_dates' => 'present|array|list|max:100', 'closed_dates.*' => 'required|date_format:Y-m-d',
            ],
            'hero' => [
                'headline' => $optional, 'intro' => $text, 'image_media_id' => $image,
                'emergency' => 'required|array:enabled,text', 'emergency.enabled' => 'required|boolean', 'emergency.text' => $optional,
                'highlights' => 'required|array|list|size:4', 'highlights.*' => 'array:label,icon,enabled',
                'highlights.*.label' => $optional, 'highlights.*.enabled' => 'required|boolean',
                'highlights.*.icon' => ['required', Rule::in(WebsiteContent::ICONS)],
                'cta' => 'required|array:heading,body', 'cta.heading' => $optional, 'cta.body' => $text,
                'booking_steps' => 'required|array|list|size:3', 'booking_steps.*' => 'array:title,description',
                'booking_steps.*.title' => $optional, 'booking_steps.*.description' => $text, 'insurance_intro' => $text,
            ],
            'privacy' => [
                'version' => 'required|integer|min:1', 'body' => 'required|array|list|min:1|max:20',
                'body.*' => 'array:heading,text', 'body.*.heading' => $optional,
                'body.*.text' => 'required|string|max:2000', 'consent_text' => 'required|string|max:2000',
            ],
            'search_settings' => $search,
        };
    }
}
