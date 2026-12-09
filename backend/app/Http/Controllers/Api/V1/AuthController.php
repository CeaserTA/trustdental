<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Resources\UserResource;
use App\Models\AuditLog;
use App\Models\User;
use App\Models\UserInviteToken;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Password;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Str;

class AuthController extends Controller
{
    private const MAX_ATTEMPTS = 5;
    private const LOCKOUT_SECONDS = 300; // 5 minutes

    public function login(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'email' => ['required', 'email'],
            'password' => ['required', 'string'],
        ]);

        $email = Str::lower(trim($validated['email']));
        $throttleKey = 'login:'.$email.'|'.$request->ip();

        if (RateLimiter::tooManyAttempts($throttleKey, self::MAX_ATTEMPTS)) {
            $seconds = RateLimiter::availableIn($throttleKey);
            $minutes = max(1, (int) ceil($seconds / 60));

            AuditLog::record(
                action: 'login_locked',
                auditableType: 'User',
                newValues: ['email' => $email],
            );

            return response()->json([
                'message' => "Account temporarily locked after repeated failed sign-in attempts. Try again in {$minutes} minute".($minutes === 1 ? '' : 's').'.',
            ], 429);
        }

        $user = User::where('email', $email)->first();

        if ($user && ! $user->is_active) {
            AuditLog::record(
                action: 'login_failed',
                auditableType: 'User',
                auditableId: $user->id,
                newValues: ['email' => $email, 'reason' => 'deactivated'],
                userId: $user->id,
            );

            return response()->json([
                'message' => 'This account has been deactivated. Contact the clinic administrator.',
            ], 403);
        }

        if (! $user || ! Hash::check($validated['password'], $user->password)) {
            RateLimiter::hit($throttleKey, self::LOCKOUT_SECONDS);
            $remaining = max(0, self::MAX_ATTEMPTS - RateLimiter::attempts($throttleKey));

            AuditLog::record(
                action: 'login_failed',
                auditableType: 'User',
                auditableId: $user?->id,
                newValues: ['email' => $email, 'reason' => 'invalid_credentials'],
                userId: $user?->id,
            );

            if ($remaining === 0) {
                return response()->json([
                    'message' => 'Too many failed sign-in attempts. This email is temporarily locked for 5 minutes.',
                ], 429);
            }

            return response()->json([
                'message' => 'The email address or password you entered is incorrect.',
                'errors' => [
                    'email' => ['The email address or password you entered is incorrect.'],
                ],
            ], 422);
        }

        RateLimiter::clear($throttleKey);
        Auth::guard('web')->login($user);
        if ($request->hasSession()) {
            $request->session()->regenerate();
        }

        $user->forceFill(['last_login_at' => now()])->saveQuietly();

        AuditLog::record(
            action: 'login',
            auditableType: 'User',
            auditableId: $user->id,
            newValues: ['email' => $user->email],
            userId: $user->id,
        );

        return response()->json([
            'data' => new UserResource($user),
        ]);
    }

    public function logout(Request $request): Response
    {
        Auth::guard('web')->logout();
        if ($request->hasSession()) {
            $request->session()->invalidate();
            $request->session()->regenerateToken();
        }

        return response()->noContent();
    }

    public function me(Request $request): JsonResponse
    {
        return response()->json([
            'data' => new UserResource($request->user()),
        ]);
    }

    public function changePassword(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'current_password' => ['required', 'string'],
            'password' => ['required', 'string', 'min:8', 'confirmed'],
        ]);

        $user = $request->user();

        if (! Hash::check($validated['current_password'], $user->password)) {
            return response()->json([
                'message' => 'Your current password is incorrect.',
                'errors' => [
                    'current_password' => ['Your current password is incorrect.'],
                ],
            ], 422);
        }

        $user->update(['password' => $validated['password']]);

        return response()->json([
            'message' => 'Your password has been updated.',
        ]);
    }

    public function forgotPassword(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'email' => ['required', 'email'],
        ]);

        $user = User::where('email', Str::lower(trim($validated['email'])))
            ->where('is_active', true)
            ->first();

        if ($user) {
            Password::broker()->createToken($user);
        }

        return response()->json([
            'message' => 'If an active staff account matches that email, a password reset link has been sent.',
        ]);
    }

    public function resetPassword(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'token' => ['required', 'string'],
            'email' => ['required', 'email'],
            'password' => ['required', 'string', 'min:8', 'confirmed'],
        ]);

        $email = Str::lower(trim($validated['email']));
        $user = User::where('email', $email)->first();

        if (! $user || ! $user->is_active) {
            return response()->json([
                'message' => 'This account is not active or does not exist.',
            ], 403);
        }

        // Check one-time staff invite token first
        $invite = UserInviteToken::where('user_id', $user->id)
            ->where('token', $validated['token'])
            ->whereNull('used_at')
            ->where('expires_at', '>', now())
            ->first();

        if ($invite) {
            $user->update(['password' => $validated['password']]);
            $invite->update(['used_at' => now()]);
            // Expire any other unused invites for this user
            UserInviteToken::where('user_id', $user->id)
                ->whereNull('used_at')
                ->update(['used_at' => now()]);
            RateLimiter::clear('login:'.$email.'|'.$request->ip());

            AuditLog::record(
                action: 'password_set_via_invite',
                auditableType: 'User',
                auditableId: $user->id,
                newValues: ['email' => $user->email],
                userId: $user->id,
            );

            return response()->json([
                'message' => 'Your password has been created. You can now sign in.',
            ]);
        }

        if (! Password::broker()->tokenExists($user, $validated['token'])) {
            return response()->json([
                'message' => 'This password link is invalid or has expired.',
                'errors' => ['token' => ['Invalid or expired link.']],
            ], 422);
        }

        $user->update(['password' => $validated['password']]);
        Password::broker()->deleteToken($user);
        RateLimiter::clear('login:'.$email.'|'.$request->ip());

        return response()->json([
            'message' => 'Password reset successfully. You can now sign in.',
        ]);
    }
}
