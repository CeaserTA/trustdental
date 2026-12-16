<?php

namespace App\Http\Controllers\Api\V1;

use App\Enums\Role;
use App\Http\Controllers\Controller;
use App\Http\Resources\UserResource;
use App\Models\DentistShift;
use App\Models\User;
use App\Models\UserInviteToken;
use App\Rules\UgandaPhone;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

class UserController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        Gate::authorize('viewAny', User::class);

        $query = User::query();

        if ($search = trim((string) $request->query('search', ''))) {
            $query->where(function ($q) use ($search) {
                $q->where('name', 'like', "%{$search}%")
                    ->orWhere('email', 'like', "%{$search}%")
                    ->orWhere('phone', 'like', "%{$search}%");
            });
        }

        $role = $request->query('role');
        if ($role && $role !== 'all') {
            $query->where('role', $role);
        }

        $isActive = $request->query('is_active');
        if ($isActive === 'active') {
            $query->where('is_active', true);
        } elseif ($isActive === 'inactive') {
            $query->where('is_active', false);
        }

        $sort = (string) $request->query('sort', 'name');
        $direction = str_starts_with($sort, '-') ? 'desc' : 'asc';
        $field = ltrim($sort, '-');
        if (! in_array($field, ['name', 'role', 'last_login_at', 'created_at'], true)) {
            $field = 'name';
        }
        $query->orderBy($field, $direction);

        $perPage = min(100, max(1, (int) $request->query('per_page', 20)));
        $paginator = $query->paginate($perPage);

        return response()->json([
            'data' => UserResource::collection($paginator->items()),
            'meta' => [
                'current_page' => $paginator->currentPage(),
                'per_page' => $paginator->perPage(),
                'total' => $paginator->total(),
                'last_page' => $paginator->lastPage(),
            ],
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        Gate::authorize('create', User::class);

        $validated = $request->validate([
            'name' => ['required', 'string', 'min:2', 'max:255'],
            'email' => ['required', 'email', 'max:255', 'unique:users,email'],
            'phone' => ['required', 'string', 'max:30', new UgandaPhone()],
            'role' => ['required', Rule::in(Role::values())],
            'password' => ['nullable', 'string', 'min:8'],
        ]);

        $hasExplicitPassword = ! empty($validated['password']);

        $user = User::create([
            'name' => trim($validated['name']),
            'email' => Str::lower(trim($validated['email'])),
            'phone' => trim($validated['phone']),
            'role' => $validated['role'],
            'schedule_mode' => 'weekly',
            'password' => $hasExplicitPassword ? $validated['password'] : Str::random(40),
            'is_active' => true,
        ]);

        $inviteLink = null;
        $inviteExpiresAt = null;
        $emailSent = false;

        if (! $hasExplicitPassword) {
            $invite = UserInviteToken::create([
                'user_id' => $user->id,
                'token' => Str::random(64),
                'expires_at' => now()->addHours(48),
                'created_by' => $request->user()->id,
            ]);
            $invite->setRelation('user', $user);
            $inviteLink = $invite->buildInviteUrl();
            $inviteExpiresAt = $invite->expires_at->toIso8601String();

            try {
                Mail::raw(
                    "Hello {$user->name},\n\n"
                    . "An account has been created for you on the Trust Dental Record System.\n\n"
                    . "Click the one-time link below to create your password and sign in:\n"
                    . "{$inviteLink}\n\n"
                    . "This link expires automatically as soon as it is used (or after 48 hours).\n\n"
                    . "— Trust Dental Clinic",
                    function ($message) use ($user) {
                        $message->to($user->email, $user->name)
                            ->subject('Set up your Trust Dental staff account');
                    }
                );
                $emailSent = true;
            } catch (\Throwable $e) {
                Log::warning('Could not send staff invite email; link remains available on Admin dashboard.', [
                    'user_id' => $user->id,
                    'error' => $e->getMessage(),
                ]);
            }
        }

        return response()->json([
            'data' => new UserResource($user),
            'invite_link' => $inviteLink,
            'invite_expires_at' => $inviteExpiresAt,
            'email_sent' => $emailSent,
        ], 201);
    }

    public function pendingInvites(): JsonResponse
    {
        Gate::authorize('viewAny', User::class);

        $invites = UserInviteToken::with('user')
            ->whereNull('used_at')
            ->where('expires_at', '>', now())
            ->orderByDesc('created_at')
            ->get()
            ->filter(fn (UserInviteToken $inv) => $inv->user && $inv->user->is_active)
            ->map(fn (UserInviteToken $inv) => [
                'id' => $inv->id,
                'user_id' => $inv->user_id,
                'user_name' => $inv->user->name,
                'user_email' => $inv->user->email,
                'user_role' => $inv->user->role->value,
                'invite_link' => $inv->buildInviteUrl(),
                'expires_at' => $inv->expires_at->toIso8601String(),
                'created_at' => $inv->created_at?->toIso8601String(),
            ])
            ->values();

        return response()->json(['data' => $invites]);
    }

    public function show(User $user): JsonResponse
    {
        Gate::authorize('view', $user);

        return response()->json([
            'data' => new UserResource($user),
        ]);
    }

    public function update(Request $request, User $user): JsonResponse
    {
        Gate::authorize('update', $user);

        $validated = $request->validate([
            'name' => ['required', 'string', 'min:2', 'max:255'],
            'email' => ['required', 'email', 'max:255', Rule::unique('users', 'email')->ignore($user->id)],
            'phone' => ['required', 'string', 'max:30', new UgandaPhone()],
            'role' => ['required', Rule::in(Role::values())],
        ]);

        $user->update([
            'name' => trim($validated['name']),
            'email' => Str::lower(trim($validated['email'])),
            'phone' => trim($validated['phone']),
            'role' => $validated['role'],
        ]);

        return response()->json([
            'data' => new UserResource($user),
        ]);
    }

    public function deactivate(Request $request, User $user): JsonResponse
    {
        Gate::authorize('manageStatus', $user);

        if ($user->id === $request->user()->id) {
            return response()->json([
                'message' => 'You cannot deactivate your own account.',
            ], 422);
        }

        $user->update(['is_active' => false]);

        return response()->json([
            'data' => new UserResource($user),
        ]);
    }

    public function activate(User $user): JsonResponse
    {
        Gate::authorize('manageStatus', $user);

        $user->update(['is_active' => true]);

        return response()->json([
            'data' => new UserResource($user),
        ]);
    }

    public function resetPassword(Request $request, User $user): JsonResponse
    {
        Gate::authorize('resetPassword', $user);

        $validated = $request->validate([
            'password' => ['required', 'string', 'min:8'],
        ]);

        $user->update(['password' => $validated['password']]);

        return response()->json([
            'message' => "Temporary password set for {$user->name}.",
        ]);
    }

    public function dentists(): JsonResponse
    {
        $dentists = User::query()
            ->where('role', Role::Dentist->value)
            ->where('is_active', true)
            ->orderBy('name')
            ->get(['id', 'name']);

        return response()->json(['data' => $dentists]);
    }
}
