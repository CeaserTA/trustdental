<?php

namespace Database\Seeders;

use App\Models\Faq;
use App\Models\WebsiteSetting;
use App\Services\WebsiteContent;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;

class WebsiteContentSeeder extends Seeder
{
    public function run(WebsiteContent $content): void
    {
        DB::transaction(function () use ($content) {
            // This marker keeps a repeated seeder run from restoring deleted FAQs.
            $firstRun = ! WebsiteSetting::where('key', 'clinic')->exists();
            foreach ($content->defaults() as $key => $value) {
                WebsiteSetting::firstOrCreate(['key' => $key], ['value' => $value]);
            }
            if ($firstRun) {
                foreach ($content->seed()['faqs'] as $faq) {
                    Faq::create($faq + ['is_visible' => true]);
                }
            }
        });
    }
}
