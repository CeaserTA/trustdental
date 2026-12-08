<?php

namespace App\Policies;

use App\Enums\Role;
use App\Models\PatientFile;
use App\Models\User;

class PatientFilePolicy
{
    public function viewAny(User $user): bool
    {
        return in_array($user->role, [Role::Admin, Role::Dentist, Role::Receptionist], true);
    }

    public function view(User $user, PatientFile $file): bool
    {
        return $this->viewAny($user);
    }

    public function upload(User $user, string $category): bool
    {
        if (in_array($user->role, [Role::Admin, Role::Dentist], true)) {
            return true;
        }

        if ($user->role === Role::Receptionist) {
            return in_array($category, PatientFile::RECEPTIONIST_CATEGORIES, true);
        }

        return false;
    }

    public function delete(User $user, PatientFile $file): bool
    {
        return in_array($user->role, [Role::Admin, Role::Dentist], true);
    }
}
