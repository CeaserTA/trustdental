<?php

namespace Database\Factories;

use App\Models\Service;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Factories\Factory;

class BookingRequestFactory extends Factory
{
    public function definition(): array
    {
        return [
            'reference' => 'BR-'.fake()->unique()->numerify('############'),
            'full_name' => fake()->name(),
            'phone' => '+256772999900',
            'service_id' => fn () => Service::firstOrCreate(['code' => 'BOOK-DEMO'], [
                'name' => 'Dental consultation', 'category' => 'Consultation', 'default_price' => 0,
            ])->id,
            'preferred_starts_at' => CarbonImmutable::tomorrow('Africa/Kampala')->setTime(9, 0)->toDateTimeString(),
            'is_returning_patient' => 'unsure',
            'consent_text_version' => 1,
            'consent_given_at' => now(),
            'status' => 'new',
        ];
    }
}
