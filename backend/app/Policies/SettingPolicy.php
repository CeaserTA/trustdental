<?php

namespace App\Policies;

use App\Enums\Role;
use App\Models\Setting;
use App\Models\User;

class SettingPolicy
{
    public function update(User $user): bool
    {
        return $user->hasRole(Role::Admin);
    }
}
