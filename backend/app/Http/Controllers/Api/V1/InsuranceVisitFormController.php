<?php

namespace App\Http\Controllers\Api\V1;

use App\Enums\Role;
use App\Http\Controllers\Controller;
use App\Models\AuditLog;
use App\Models\InsuranceVisitForm;
use App\Models\Visit;
use App\Services\InsuranceVisitFormService;
use App\Support\ClinicTime;
use Barryvdh\DomPDF\Facade\Pdf;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\HttpFoundation\StreamedResponse;

class InsuranceVisitFormController extends Controller
{
    public function __construct(
        private readonly InsuranceVisitFormService $forms,
    ) {}

    private function ensureReadRole(Request $request): void
    {
        abort_unless(
            in_array($request->user()->role, [Role::Admin, Role::Receptionist, Role::Accountant], true),
            403
        );
    }

    /**
     * GET /api/v1/visits/{visit}/insurance-form
     */
    public function show(Request $request, Visit $visit): JsonResponse
    {
        $this->ensureReadRole($request);

        return response()->json([
            'data' => $this->forms->getFormSummary($visit),
        ]);
    }

    /**
     * GET /api/v1/visits/{visit}/insurance-form/pdf
     */
    public function pdf(Request $request, Visit $visit): Response
    {
        $this->ensureReadRole($request);

        $result = $this->forms->generateOrRefreshForPrint($visit, $request->user());
        $form = $result['form'];
        $snapshot = $result['snapshot'];
        $isSignedCopy = $result['is_signed_copy'];

        $signedAtDisplay = $form->signed_at
            ? $form->signed_at->copy()->setTimezone(ClinicTime::ZONE)->format('d M Y, H:i') . ' EAT'
            : null;

        $pdf = Pdf::loadView('pdf.insurance-visit-form', [
            'form' => $form,
            'snapshot' => $snapshot,
            'isSignedCopy' => $isSignedCopy,
            'signedAtDisplay' => $signedAtDisplay,
            'logoDataUri' => InsuranceVisitFormService::resolveClinicLogoDataUri(),
        ])->setPaper('a4');

        return $pdf->stream("{$form->form_number}.pdf");
    }

    /**
     * POST /api/v1/visits/{visit}/insurance-form/mark-signed
     */
    public function markSigned(Request $request, Visit $visit): JsonResponse
    {
        abort_unless(
            in_array($request->user()->role, [Role::Admin, Role::Receptionist], true),
            403
        );

        $data = $request->validate([
            'signer_type' => ['required', 'string', 'in:patient,guardian'],
            'guardian_name' => ['nullable', 'string', 'max:150'],
            'guardian_relationship' => ['nullable', 'string', 'max:80'],
            'guardian_phone' => ['nullable', 'string', 'max:32'],
            'signed_at' => ['nullable', 'date'],
            'scan' => ['nullable', 'file', 'max:5120'],
        ]);

        $form = $this->forms->markSigned(
            $visit,
            $request->user(),
            $data,
            $request->file('scan')
        );

        return response()->json([
            'data' => $this->forms->getFormSummary($visit->fresh()),
            'form' => $this->forms->formatForm($form),
        ]);
    }

    /**
     * POST /api/v1/visits/{visit}/insurance-form/void (Admin only)
     */
    public function void(Request $request, Visit $visit): JsonResponse
    {
        abort_unless($request->user()->role === Role::Admin, 403);

        $data = $request->validate([
            'reason' => ['required', 'string', 'min:3', 'max:500'],
        ]);

        $this->forms->voidForm($visit, $request->user(), $data['reason']);

        return response()->json([
            'data' => $this->forms->getFormSummary($visit->fresh()),
        ]);
    }

    /**
     * GET /api/v1/insurance-forms/{form}/scan
     * Authorized download from private local disk, audited.
     */
    public function downloadScan(Request $request, InsuranceVisitForm $form): StreamedResponse|Response
    {
        $this->ensureReadRole($request);

        if (! $form->scan_path || ! Storage::disk('local')->exists($form->scan_path)) {
            abort(404, 'Signed form scan not found.');
        }

        AuditLog::record(
            action: 'insurance_form_scan_downloaded',
            auditableType: 'InsuranceVisitForm',
            auditableId: $form->id,
            newValues: [
                'form_number' => $form->form_number,
                'visit_id' => $form->visit_id,
                'user_id' => $request->user()->id,
            ],
            isFinancial: true
        );

        $ext = pathinfo($form->scan_path, PATHINFO_EXTENSION) ?: 'bin';
        $downloadName = "{$form->form_number}-signed.{$ext}";

        return Storage::disk('local')->response($form->scan_path, $downloadName, [
            'Content-Type' => $form->scan_mime ?: 'application/octet-stream',
            'Content-Disposition' => 'inline; filename="' . $downloadName . '"',
        ]);
    }

    /**
     * GET /api/v1/insurance-forms?status=unsigned&from=&to=&provider_id=
     */
    public function index(Request $request): JsonResponse
    {
        $this->ensureReadRole($request);

        $status = (string) $request->query('status', 'unsigned');
        $from = $request->query('from') ?: null;
        $to = $request->query('to') ?: null;
        $providerId = $request->query('provider_id') ? (int) $request->query('provider_id') : null;

        if ($status !== 'unsigned') {
            $query = InsuranceVisitForm::query()
                ->with(['visit.patient', 'visit.dentist', 'generatedBy', 'signatureReceivedBy'])
                ->orderByDesc('id');

            if (in_array($status, [
                InsuranceVisitForm::STATUS_PENDING_SIGNATURE,
                InsuranceVisitForm::STATUS_SIGNED,
                InsuranceVisitForm::STATUS_VOID,
            ], true)) {
                $query->where('status', $status);
            }

            $rows = $query->limit(200)->get()->map(fn (InsuranceVisitForm $f) => $this->forms->formatForm($f))->values()->all();

            return response()->json([
                'data' => $rows,
                'meta' => ['count' => count($rows), 'status' => $status],
            ]);
        }

        $rows = $this->forms->listUnsignedForms($from, $to, $providerId);

        return response()->json([
            'data' => $rows,
            'meta' => [
                'count' => count($rows),
                'status' => 'unsigned',
                'total_insurer_amount' => (int) collect($rows)->sum('insurer_amount'),
            ],
        ]);
    }
}
