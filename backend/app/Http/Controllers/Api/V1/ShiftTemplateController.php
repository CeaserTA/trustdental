<?php

namespace App\Http\Controllers\Api\V1;

use App\Enums\Role;
use App\Http\Controllers\Controller;
use App\Models\ShiftTemplate;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class ShiftTemplateController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $user = $request->user();
        abort_unless(in_array($user->role, [Role::Admin, Role::Receptionist, Role::Dentist], true), 403);

        $templates = ShiftTemplate::query()
            ->orderBy('start_time')
            ->orderBy('name')
            ->get()
            ->map(fn (ShiftTemplate $t) => $this->serialize($t));

        return response()->json(['data' => $templates]);
    }

    public function store(Request $request): JsonResponse
    {
        abort_unless($request->user()->role === Role::Admin, 403);

        $validated = $request->validate([
            'name' => ['required', 'string', 'min:2', 'max:100', Rule::unique('shift_templates', 'name')],
            'start_time' => ['required', 'date_format:H:i'],
            'end_time' => ['required', 'date_format:H:i', 'after:start_time'],
        ]);

        $template = ShiftTemplate::create([
            'name' => trim($validated['name']),
            'start_time' => $validated['start_time'],
            'end_time' => $validated['end_time'],
        ]);

        return response()->json(['data' => $this->serialize($template)], 201);
    }

    public function update(Request $request, ShiftTemplate $template): JsonResponse
    {
        abort_unless($request->user()->role === Role::Admin, 403);

        $validated = $request->validate([
            'name' => ['required', 'string', 'min:2', 'max:100', Rule::unique('shift_templates', 'name')->ignore($template->id)],
            'start_time' => ['required', 'date_format:H:i'],
            'end_time' => ['required', 'date_format:H:i', 'after:start_time'],
        ]);

        $template->update([
            'name' => trim($validated['name']),
            'start_time' => $validated['start_time'],
            'end_time' => $validated['end_time'],
        ]);

        return response()->json(['data' => $this->serialize($template)]);
    }

    public function destroy(Request $request, ShiftTemplate $template): JsonResponse
    {
        abort_unless($request->user()->role === Role::Admin, 403);

        $template->delete();

        return response()->json(['message' => 'Shift template deleted.']);
    }

    private function serialize(ShiftTemplate $t): array
    {
        return [
            'id' => $t->id,
            'name' => $t->name,
            'start_time' => substr((string) $t->start_time, 0, 5),
            'end_time' => substr((string) $t->end_time, 0, 5),
        ];
    }
}
