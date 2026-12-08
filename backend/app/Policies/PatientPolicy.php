<?php

namespace App\Policies;

use App\Enums\Role;
use App\Models\Patient;
use App\Models\User;

class PatientPolicy
{
    public function viewAny(User $user): bool
    {
        return in_array($user->role, [Role::Admin, Role::Dentist, Role::Receptionist, Role::Accountant], true);
    }

    public function view(User $user, Patient $patient): bool
    {
        return $this->viewAny($user);
    }

    public function create(User $user): bool
    {
        return in_array($user->role, [Role::Admin, Role::Receptionist], true);
    }

    public function update(User $user, Patient $patient): bool
    {
        return in_array($user->role, [Role::Admin, Role::Dentist, Role::Receptionist], true);
    }

    public function delete(User $user, Patient $patient): bool
    {
        return $user->role === Role::Admin;
    }

    public function manageEmergencyContacts(User $user, Patient $patient): bool
    {
        return in_array($user->role, [Role::Admin, Role::Dentist, Role::Receptionist], true);
    }

    public function viewClinical(User $user, Patient $patient): bool
    {
        return in_array($user->role, [Role::Admin, Role::Dentist, Role::Receptionist], true);
    }

    public function updateClinical(User $user, Patient $patient): bool
    {
        return in_array($user->role, [Role::Admin, Role::Dentist], true);
    }
}
