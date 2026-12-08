<?php

namespace App\Policies;

use App\Enums\Role;
use App\Models\TreatmentPlan;
use App\Models\User;

class TreatmentPlanPolicy
{
    public function viewAny(User $user): bool
    {
        return in_array($user->role, [Role::Admin, Role::Dentist, Role::Receptionist], true);
    }

    public function view(User $user, TreatmentPlan $plan): bool
    {
        return $this->viewAny($user);
    }

    public function create(User $user): bool
    {
        return in_array($user->role, [Role::Admin, Role::Dentist], true);
    }

    public function update(User $user, TreatmentPlan $plan): bool
    {
        return in_array($user->role, [Role::Admin, Role::Dentist], true);
    }
}
