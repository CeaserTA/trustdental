<?php

namespace App\Http\Controllers\Api\V1;

use App\Enums\Role;
use App\Http\Controllers\Controller;
use App\Http\Resources\AuditLogResource;
use App\Models\AuditLog;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;

class AuditLogController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        Gate::authorize('viewAny', AuditLog::class);

        $query = AuditLog::query()->with('user:id,name')->orderByDesc('created_at');

        // Accountant sees financial entries only
        if ($request->user()->role === Role::Accountant) {
            $query->where('is_financial', true);
        }

        if ($action = $request->query('action')) {
            if ($action !== 'all') {
                $query->where('action', $action);
            }
        }

        if ($type = $request->query('auditable_type')) {
            if ($type !== 'all') {
                $query->where('auditable_type', $type);
            }
        }

        if ($search = trim((string) $request->query('search', ''))) {
            $query->where(function ($q) use ($search) {
                $q->where('auditable_type', 'like', "%{$search}%")
                    ->orWhere('action', 'like', "%{$search}%")
                    ->orWhereHas('user', fn ($u) => $u->where('name', 'like', "%{$search}%"));
            });
        }

        $logs = $query->limit(200)->get();

        return response()->json([
            'data' => AuditLogResource::collection($logs),
        ]);
    }
}
