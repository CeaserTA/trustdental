<?php

namespace Database\Seeders;

use App\Enums\Role;
use App\Models\User;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\Hash;

/**
 * Production-safe seeder: creates ONLY the initial Admin account (from env or secure default),
 * base clinic settings, service price list, insurance providers, and expense categories.
 * Does NOT seed any fake demo patients, appointments, visits, or invoices.
 */
class ProductionSeeder extends Seeder
{
    public function run(): void
    {
        $adminEmail = env('SEED_ADMIN_EMAIL', 'admin@trustdental.ug');
        $adminPassword = env('SEED_ADMIN_PASSWORD', 'ChangeMeImmediately123!');

        User::firstOrCreate(
            ['email' => $adminEmail],
            [
                'name' => env('SEED_ADMIN_NAME', 'Clinic Administrator'),
                'phone' => env('SEED_ADMIN_PHONE', '+256 772 000 001'),
                'role' => Role::Admin,
                'is_active' => true,
                'password' => Hash::make($adminPassword),
            ]
        );

        $this->call([
            SettingSeeder::class,
            BillingSeeder::class,
            SmsSeeder::class,
            WebsiteContentSeeder::class,
        ]);
    }
}
