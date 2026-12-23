<?php

namespace App\Http\Controllers\Api\V1;

use App\Enums\Role;
use App\Http\Controllers\Controller;
use App\Http\Resources\VisitResource;
use App\Http\Resources\WaiverRequestResource;
use App\Models\WaiverRequest;
use App\Services\ConsultationGateService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class WaiverRequestController extends Controller
{
    public function __construct(
        private readonly ConsultationGateService $consultationGate,
    ) {}

    public function index(Request $request): JsonResponse
    {
        abort_unless($request->user()->role === Role::Admin, 403);

        $status = $request->query('status');

        $query = WaiverRequest::query()
            ->with(['visit.patient', 'visit.dentist', 'visit.consultationInvoice', 'requestedBy', 'decidedBy'])
            ->orderByDesc('created_at');

        if ($status && in_array($status, WaiverRequest::STATUSES, true)) {
            $query->where('status', $status);
        }

        $items = $query->get();
        $pendingCount = WaiverRequest::where('status', WaiverRequest::STATUS_PENDING)->count();

        return response()->json([
            'data' => WaiverRequestResource::collection($items)->resolve($request),
            'meta' => [
                'count' => $items->count(),
                'pending_count' => $pendingCount,
            ],
        ]);
    }

    public function approve(Request $request, WaiverRequest $waiverRequest): JsonResponse
    {
        abort_unless($request->user()->role === Role::Admin, 403);

        $data = $request->validate([
            'note' => ['nullable', 'string', 'max:500'],
            'decision_note' => ['nullable', 'string', 'max:500'],
        ]);

        $note = $data['note'] ?? $data['decision_note'] ?? null;
        $result = $this->consultationGate->approveWaiverRequest($waiverRequest, $note, $request->user());

        return response()->json([
            'data' => [
                'waiver_request' => (new WaiverRequestResource($result['waiver_request']))->resolve($request),
                'visit' => (new VisitResource($result['visit']))->resolve($request),
            ],
        ]);
    }

    public function reject(Request $request, WaiverRequest $waiverRequest): JsonResponse
    {
        abort_unless($request->user()->role === Role::Admin, 403);

        $data = $request->validate([
            'note' => ['required_without:decision_note', 'nullable', 'string', 'min:2', 'max:500'],
            'decision_note' => ['required_without:note', 'nullable', 'string', 'min:2', 'max:500'],
        ]);

        $note = trim((string) ($data['note'] ?? $data['decision_note'] ?? ''));
        $updated = $this->consultationGate->rejectWaiverRequest($waiverRequest, $note, $request->user());

        return response()->json([
            'data' => new WaiverRequestResource($updated),
        ]);
    }
}
