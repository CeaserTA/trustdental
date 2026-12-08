<?php

namespace App\Policies;

use App\Enums\Role;
use App\Models\User;
use App\Models\Visit;

class VisitPolicy
{
    public function viewAny(User $user): bool
    {
        return in_array($user->role, [Role::Admin, Role::Dentist, Role::Receptionist], true);
    }

    public function view(User $user, Visit $visit): bool
    {
        return $this->viewAny($user);
    }

    public function create(User $user): bool
    {
        return in_array($user->role, [Role::Admin, Role::Dentist], true);
    }

    public function update(User $user, Visit $visit): bool
    {
        return in_array($user->role, [Role::Admin, Role::Dentist], true);
    }
}
