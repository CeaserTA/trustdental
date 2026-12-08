<?php

namespace App\Policies;

use App\Enums\Role;
use App\Models\Appointment;
use App\Models\User;

class AppointmentPolicy
{
    public function viewAny(User $user): bool
    {
        return in_array($user->role, [Role::Admin, Role::Dentist, Role::Receptionist, Role::Accountant], true);
    }

    public function view(User $user, Appointment $appointment): bool
    {
        return $this->viewAny($user);
    }

    public function create(User $user): bool
    {
        return in_array($user->role, [Role::Admin, Role::Receptionist], true);
    }

    public function update(User $user, Appointment $appointment): bool
    {
        if (in_array($user->role, [Role::Admin, Role::Receptionist], true)) {
            return true;
        }

        return $user->role === Role::Dentist && $appointment->dentist_id === $user->id;
    }

    public function updateStatus(User $user, Appointment $appointment): bool
    {
        return $this->update($user, $appointment);
    }
}
