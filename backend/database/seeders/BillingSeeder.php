<?php

namespace Database\Seeders;

use App\Models\ExpenseCategory;
use App\Models\InsuranceProvider;
use App\Models\Service;
use Illuminate\Database\Seeder;

class BillingSeeder extends Seeder
{
    public function run(): void
    {
        $services = [
            ['code' => 'CONS-01', 'name' => 'General Dental Consultation', 'category' => 'Consultation', 'default_price' => 50000],
            ['code' => 'SCAL-01', 'name' => 'Scaling & Polishing', 'category' => 'Preventive', 'default_price' => 120000],
            ['code' => 'FILL-01', 'name' => 'Composite Tooth Filling', 'category' => 'Restorative', 'default_price' => 150000],
            ['code' => 'EXTR-01', 'name' => 'Simple Tooth Extraction', 'category' => 'Surgery', 'default_price' => 100000],
            ['code' => 'RCT-01', 'name' => 'Root Canal Therapy (Single/Premolar)', 'category' => 'Endodontics', 'default_price' => 350000],
            ['code' => 'XRAY-01', 'name' => 'Periapical Dental X-Ray', 'category' => 'Diagnostics', 'default_price' => 40000],
            ['code' => 'CRWN-01', 'name' => 'Porcelain Fused to Metal Crown', 'category' => 'Prosthodontics', 'default_price' => 650000],
        ];

        foreach ($services as $service) {
            Service::updateOrCreate(['code' => $service['code']], [...$service, 'is_active' => true]);
        }

        $providers = [
            ['name' => 'UAP Old Mutual Uganda', 'contact' => '+256 414 332 700', 'notes' => 'Requires pre-authorization for crowns and RCT.'],
            ['name' => 'Jubilee Health Insurance', 'contact' => '+256 312 260 880', 'notes' => 'Direct billing with member card verification.'],
            ['name' => 'AAR Health Services', 'contact' => '+256 414 560 900', 'notes' => 'Standard dental copay applies.'],
        ];

        foreach ($providers as $provider) {
            InsuranceProvider::updateOrCreate(['name' => $provider['name']], [...$provider, 'is_active' => true]);
        }

        $categories = [
            'Dental Supplies & Consumables',
            'Laboratory Fees',
            'Rent & Utilities',
            'Staff Salaries & Allowances',
            'Equipment Maintenance',
            'Cleaning & Sterilization',
        ];

        foreach ($categories as $cat) {
            ExpenseCategory::firstOrCreate(['name' => $cat]);
        }
    }
}
