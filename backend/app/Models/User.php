<?php

namespace App\Models;

use App\Enums\Role;
use App\Traits\Auditable;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Laravel\Sanctum\HasApiTokens;

class User extends Authenticatable
{
    use Auditable, HasApiTokens, HasFactory, Notifiable;

    protected static function booted(): void
    {
        static::created(function (User $user): void {
            if ($user->role !== Role::Dentist) {
                return;
            }
            if (($user->schedule_mode ?? 'weekly') !== 'weekly') {
                return;
            }
            if (! Schema::hasTable('dentist_shifts')) {
                return;
            }
            if (DB::table('dentist_shifts')->where('user_id', $user->id)->exists()) {
                return;
            }

            $now = now();
            $rows = [];
            foreach ([[1, '08:00', '17:00'], [2, '08:00', '17:00'], [3, '08:00', '17:00'], [4, '08:00', '17:00'], [5, '08:00', '17:00'], [6, '09:00', '13:00']] as [$weekday, $start, $end]) {
                $rows[] = [
                    'user_id' => $user->id,
                    'weekday' => $weekday,
                    'start_time' => $start,
                    'end_time' => $end,
                    'created_at' => $now,
                    'updated_at' => $now,
                ];
            }
            DB::table('dentist_shifts')->insert($rows);
        });
    }

    protected $fillable = [
        'name',
        'email',
        'phone',
        'password',
        'role',
        'schedule_mode',
        'is_active',
        'last_login_at',
    ];

    protected $hidden = [
        'password',
        'remember_token',
    ];

    protected function casts(): array
    {
        return [
            'email_verified_at' => 'datetime',
            'password' => 'hashed',
            'role' => Role::class,
            'is_active' => 'boolean',
            'last_login_at' => 'datetime',
        ];
    }

    public function hasRole(Role ...$roles): bool
    {
        return in_array($this->role, $roles, true);
    }

    public function dentistShifts(): HasMany
    {
        return $this->hasMany(DentistShift::class);
    }

    public function rosterEntries(): HasMany
    {
        return $this->hasMany(RosterEntry::class);
    }

    public function timeOff(): HasMany
    {
        return $this->hasMany(DentistTimeOff::class);
    }
}
