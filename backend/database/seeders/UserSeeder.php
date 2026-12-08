<?php

namespace Database\Seeders;

use App\Enums\Role;
use App\Models\User;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\Hash;

class UserSeeder extends Seeder
{
    public function run(): void
    {
        $password = Hash::make('Password123!');

        $staff = [
            [
                'name' => 'Kigozi David',
                'email' => 'admin@trustdental.ug',
                'phone' => '+256 772 200 101',
                'role' => Role::Admin,
                'is_active' => true,
            ],
            [
                'name' => 'Dr. Nabukenya Ruth',
                'email' => 'ruth.nabukenya@trustdental.ug',
                'phone' => '+256 772 200 102',
                'role' => Role::Dentist,
                'is_active' => true,
            ],
            [
                'name' => 'Nakato Brenda',
                'email' => 'brenda.nakato@trustdental.ug',
                'phone' => '+256 772 200 103',
                'role' => Role::Receptionist,
                'is_active' => true,
            ],
            [
                'name' => 'Mugisha Ronald',
                'email' => 'ronald.mugisha@trustdental.ug',
                'phone' => '+256 772 200 104',
                'role' => Role::Accountant,
                'is_active' => true,
            ],
            [
                'name' => 'Dr. Ssemogerere Paul',
                'email' => 'paul.ssemogerere@trustdental.ug',
                'phone' => '+256 772 200 105',
                'role' => Role::Dentist,
                'is_active' => true,
            ],
            [
                'name' => 'Dr. Mugisha Ivan',
                'email' => 'ivan.mugisha@trustdental.ug',
                'phone' => '+256 772 200 106',
                'role' => Role::Dentist,
                'is_active' => true,
            ],
            [
                'name' => 'Nambi Sarah',
                'email' => 'sarah.nambi@trustdental.ug',
                'phone' => '+256 772 200 107',
                'role' => Role::Receptionist,
                'is_active' => false,
            ],
        ];

        foreach ($staff as $item) {
            User::updateOrCreate(
                ['email' => $item['email']],
                array_merge($item, ['password' => $password])
            );
        }
    }
}
