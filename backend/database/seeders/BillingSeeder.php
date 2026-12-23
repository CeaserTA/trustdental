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
            ['code' => 'CONS-01', 'name' => 'General Dental Consultation', 'category' => 'Consultation', 'item_type' => Service::TYPE_CONSULTATION, 'default_price' => 50000, 'show_on_website' => false],
            ['code' => 'SCAL-01', 'name' => 'Scaling & Polishing', 'category' => 'Preventive', 'item_type' => Service::TYPE_SERVICE, 'default_price' => 120000],
            ['code' => 'FILL-01', 'name' => 'Composite Tooth Filling', 'category' => 'Restorative', 'item_type' => Service::TYPE_SERVICE, 'default_price' => 150000],
            ['code' => 'EXTR-01', 'name' => 'Simple Tooth Extraction', 'category' => 'Surgery', 'item_type' => Service::TYPE_SERVICE, 'default_price' => 100000],
            ['code' => 'RCT-01', 'name' => 'Root Canal Therapy (Single/Premolar)', 'category' => 'Endodontics', 'item_type' => Service::TYPE_SERVICE, 'default_price' => 350000],
            ['code' => 'XRAY-01', 'name' => 'Periapical Dental X-Ray', 'category' => 'Diagnostics', 'item_type' => Service::TYPE_SERVICE, 'default_price' => 40000],
            ['code' => 'CRWN-01', 'name' => 'Porcelain Fused to Metal Crown', 'category' => 'Prosthodontics', 'item_type' => Service::TYPE_SERVICE, 'default_price' => 650000],
        ];

        foreach ($services as $service) {
            Service::firstOrCreate(
                ['code' => $service['code']],
                [...$service, 'is_active' => true, 'out_of_stock' => false]
            );
        }

        // Seed ten dental medicines on the price list (never overwrite existing rows).
        $medicines = [
            ['code' => 'MED-01', 'name' => 'Amoxicillin', 'category' => 'Antibiotics', 'strength' => '500mg', 'unit' => 'capsule', 'default_price' => 1000],
            ['code' => 'MED-02', 'name' => 'Paracetamol', 'category' => 'Analgesics', 'strength' => '500mg', 'unit' => 'tablet', 'default_price' => 500],
            ['code' => 'MED-03', 'name' => 'Ibuprofen', 'category' => 'Analgesics', 'strength' => '400mg', 'unit' => 'tablet', 'default_price' => 500],
            ['code' => 'MED-04', 'name' => 'Metronidazole', 'category' => 'Antibiotics', 'strength' => '400mg', 'unit' => 'tablet', 'default_price' => 800],
            ['code' => 'MED-05', 'name' => 'Diclofenac', 'category' => 'Analgesics', 'strength' => '50mg', 'unit' => 'tablet', 'default_price' => 1000],
            ['code' => 'MED-06', 'name' => 'Chlorhexidine Mouthwash', 'category' => 'Antiseptics', 'strength' => '0.2%', 'unit' => 'bottle', 'default_price' => 25000],
            ['code' => 'MED-07', 'name' => 'Amoxicillin + Clavulanic Acid', 'category' => 'Antibiotics', 'strength' => '625mg', 'unit' => 'tablet', 'default_price' => 2500],
            ['code' => 'MED-08', 'name' => 'Clindamycin', 'category' => 'Antibiotics', 'strength' => '300mg', 'unit' => 'capsule', 'default_price' => 2000],
            ['code' => 'MED-09', 'name' => 'Cefuroxime', 'category' => 'Antibiotics', 'strength' => '500mg', 'unit' => 'tablet', 'default_price' => 3000],
            ['code' => 'MED-10', 'name' => 'Hydrogen Peroxide Dental Rinse', 'category' => 'Antiseptics', 'strength' => '3%', 'unit' => 'bottle', 'default_price' => 15000],
        ];

        foreach ($medicines as $med) {
            Service::firstOrCreate(
                ['code' => $med['code']],
                [
                    ...$med,
                    'item_type' => Service::TYPE_MEDICINE,
                    'is_active' => true,
                    'out_of_stock' => false,
                    'show_on_website' => false,
                ]
            );
        }

        $providers = [
            ['name' => 'UAP Old Mutual Uganda', 'contact' => '+256 414 332 700', 'notes' => 'Requires pre-authorization for crowns and RCT.'],
            ['name' => 'Jubilee Health Insurance', 'contact' => '+256 312 260 880', 'notes' => 'Direct billing with member card verification.'],
            ['name' => 'AAR Health Services', 'contact' => '+256 414 560 900', 'notes' => 'Standard dental copay applies.'],
        ];

        foreach ($providers as $provider) {
            InsuranceProvider::firstOrCreate(['name' => $provider['name']], [...$provider, 'is_active' => true]);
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
