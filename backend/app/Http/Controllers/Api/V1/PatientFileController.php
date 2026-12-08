<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Resources\PatientFileResource;
use App\Models\AuditLog;
use App\Models\Patient;
use App\Models\PatientFile;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\StreamedResponse;

class PatientFileController extends Controller
{
    private const ALLOWED_MIMES = [
        'image/jpeg',
        'image/png',
        'image/webp',
        'application/pdf',
    ];

    public function index(Request $request, Patient $patient): JsonResponse
    {
        $this->authorize('viewAny', PatientFile::class);

        $files = $patient->files()
            ->with('uploadedBy')
            ->orderByDesc('created_at')
            ->get();

        return response()->json([
            'data' => PatientFileResource::collection($files)->resolve($request),
        ]);
    }

    public function store(Request $request, Patient $patient): JsonResponse
    {
        $data = $request->validate([
            'file' => ['required', 'file', 'max:10240'], // 10 MB max
            'category' => ['required', Rule::in(PatientFile::CATEGORIES)],
            'description' => ['nullable', 'string', 'max:500'],
            'visit_id' => ['nullable', 'integer', 'exists:visits,id'],
        ]);

        $this->authorize('upload', [PatientFile::class, $data['category']]);

        $uploaded = $request->file('file');
        $detectedMime = $uploaded->getMimeType() ?: $uploaded->getClientMimeType();

        if (! in_array($detectedMime, self::ALLOWED_MIMES, true)) {
            return response()->json([
                'message' => 'Unsupported file type. Allowed types: JPEG, PNG, WebP, and PDF.',
                'errors' => [
                    'file' => ['Unsupported file type. Allowed types: JPEG, PNG, WebP, and PDF.'],
                ],
            ], 422);
        }

        $extension = $uploaded->guessExtension() ?: $uploaded->getClientOriginalExtension() ?: 'bin';
        $safeFilename = Str::uuid()->toString() . '.' . strtolower($extension);
        $directory = "patient_files/{$patient->id}";
        $storedPath = $uploaded->storeAs($directory, $safeFilename, 'local');

        $record = $patient->files()->create([
            'visit_id' => $data['visit_id'] ?? null,
            'category' => $data['category'],
            'disk' => 'local',
            'storage_path' => $storedPath,
            'original_name' => $uploaded->getClientOriginalName(),
            'mime_type' => $detectedMime,
            'size' => $uploaded->getSize(),
            'uploaded_by' => $request->user()->id,
            'description' => $data['description'] ?? null,
        ]);

        return response()->json([
            'data' => new PatientFileResource($record->load('uploadedBy')),
        ], 201);
    }

    public function download(Request $request, PatientFile $file): StreamedResponse
    {
        $this->authorize('view', $file);

        $disk = Storage::disk($file->disk ?: 'local');
        abort_unless($disk->exists($file->storage_path), 404, 'File not found on storage.');

        AuditLog::record(
            action: 'downloaded',
            auditableType: 'PatientFile',
            auditableId: $file->id,
            newValues: [
                'patient_id' => $file->patient_id,
                'original_name' => $file->original_name,
                'category' => $file->category,
            ]
        );

        return $disk->response($file->storage_path, $file->original_name, [
            'Content-Type' => $file->mime_type,
            'X-Content-Type-Options' => 'nosniff',
        ]);
    }

    public function destroy(PatientFile $file): JsonResponse
    {
        $this->authorize('delete', $file);

        $file->delete();

        return response()->json(null, 204);
    }
}
