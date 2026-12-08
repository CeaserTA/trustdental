<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Resources\VisitResource;
use App\Models\Patient;
use App\Models\Visit;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class VisitController extends Controller
{
    public function index(Request $request, Patient $patient): JsonResponse
    {
        $this->authorize('viewAny', Visit::class);

        $visits = $patient->visits()
            ->with('dentist')
            ->orderByDesc('visited_at')
            ->get();

        return response()->json([
            'data' => VisitResource::collection($visits)->resolve($request),
        ]);
    }

    public function store(Request $request, Patient $patient): JsonResponse
    {
        $this->authorize('create', Visit::class);

        $data = $request->validate([
            'appointment_id' => ['nullable', 'integer', 'exists:appointments,id'],
            'dentist_id' => ['nullable', 'integer', 'exists:users,id'],
            'visited_at' => ['required', 'date'],
            'chief_complaint' => ['required', 'string', 'max:500'],
            'diagnosis' => ['required', 'string'],
            'treatment_notes' => ['required', 'string'],
            'teeth_treated' => ['nullable', 'string', 'max:255'],
            'follow_up_date' => ['nullable', 'date'],
        ]);

        $visit = $patient->visits()->create([
            'appointment_id' => $data['appointment_id'] ?? null,
            'dentist_id' => $data['dentist_id'] ?? $request->user()->id,
            'visited_at' => Carbon::parse($data['visited_at']),
            'chief_complaint' => $data['chief_complaint'],
            'diagnosis' => $data['diagnosis'],
            'treatment_notes' => $data['treatment_notes'],
            'teeth_treated' => $data['teeth_treated'] ?? null,
            'follow_up_date' => $data['follow_up_date'] ?? null,
        ]);

        return response()->json([
            'data' => new VisitResource($visit->load('dentist')),
        ], 201);
    }

    public function show(Visit $visit): JsonResponse
    {
        $this->authorize('view', $visit);

        return response()->json([
            'data' => new VisitResource($visit->load('dentist')),
        ]);
    }

    public function update(Request $request, Visit $visit): JsonResponse
    {
        $this->authorize('update', $visit);

        $data = $request->validate([
            'visited_at' => ['sometimes', 'required', 'date'],
            'chief_complaint' => ['sometimes', 'required', 'string', 'max:500'],
            'diagnosis' => ['sometimes', 'required', 'string'],
            'treatment_notes' => ['sometimes', 'required', 'string'],
            'teeth_treated' => ['nullable', 'string', 'max:255'],
            'follow_up_date' => ['nullable', 'date'],
        ]);

        if (isset($data['visited_at'])) {
            $data['visited_at'] = Carbon::parse($data['visited_at']);
        }

        $visit->update($data);

        return response()->json([
            'data' => new VisitResource($visit->fresh()->load('dentist')),
        ]);
    }
}
