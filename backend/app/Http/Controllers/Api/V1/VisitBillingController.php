<?php

namespace App\Http\Controllers\Api\V1;

use App\Enums\Role;
use App\Http\Controllers\Controller;
use App\Http\Resources\InvoiceResource;
use App\Http\Resources\VisitResource;
use App\Models\PrescriptionItem;
use App\Models\Setting;
use App\Models\Visit;
use App\Services\VisitBillingService;
use Barryvdh\DomPDF\Facade\Pdf;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

class VisitBillingController extends Controller
{
    public function __construct(private readonly VisitBillingService $billing) {}

    private function ensureBillingDesk(Request $request): void
    {
        abort_unless(
            in_array($request->user()->role, [Role::Admin, Role::Receptionist], true),
            403
        );
    }

    public function showBill(Request $request, Visit $visit): JsonResponse
    {
        $this->ensureBillingDesk($request);

        return response()->json([
            'data' => $this->billing->getBillPayload($visit, $request),
        ]);
    }

    public function previewCoverage(Request $request, Visit $visit): JsonResponse
    {
        $this->ensureBillingDesk($request);

        $data = $request->validate([
            'patient_insurance_id' => ['nullable', 'integer', 'exists:patient_insurances,id'],
            'discount_amount' => ['nullable', 'integer', 'min:0'],
        ]);

        $preview = $this->billing->previewCoverage(
            $visit,
            isset($data['patient_insurance_id']) ? (int) $data['patient_insurance_id'] : null,
            (int) ($data['discount_amount'] ?? 0)
        );

        return response()->json(['data' => $preview]);
    }

    public function issueBill(Request $request, Visit $visit): JsonResponse
    {
        $this->ensureBillingDesk($request);

        $data = $request->validate([
            'discount_amount' => ['nullable', 'integer', 'min:0'],
            'discount_reason' => ['nullable', 'string', 'max:255'],
            'apply_insurance' => ['sometimes', 'boolean'],
            'insurance_mode' => ['nullable', 'string', 'in:computed,manual'],
            'manual_reason' => ['nullable', 'string', 'max:500'],
            'self_pay_reason' => ['nullable', 'string', 'max:500'],
            'card_seen' => ['sometimes', 'boolean'],
            'insurance_amount' => ['nullable', 'integer', 'min:0'],
            'insurance_provider_name' => ['nullable', 'string', 'max:150'],
            'insurance_provider_id' => ['nullable', 'integer', 'exists:insurance_providers,id'],
            'patient_insurance_id' => ['nullable', 'integer', 'exists:patient_insurances,id'],
            'due_date' => ['nullable', 'date'],
            'no_charge_note' => ['nullable', 'string', 'max:500'],
        ]);

        $result = $this->billing->issueBill($visit, $request->user(), $data);

        return response()->json([
            'data' => [
                'visit' => (new VisitResource($result['visit']))->resolve($request),
                'invoice' => $result['invoice'] ? (new InvoiceResource($result['invoice']))->resolve($request) : null,
                'bill' => $this->billing->getBillPayload($result['visit'], $request),
            ],
        ], 201);
    }

    public function returnToDoctor(Request $request, Visit $visit): JsonResponse
    {
        $this->ensureBillingDesk($request);

        $data = $request->validate([
            'reason' => ['required', 'string', 'min:3', 'max:500'],
        ]);

        $updated = $this->billing->returnToDoctor($visit, $request->user(), $data['reason']);

        return response()->json([
            'data' => new VisitResource($updated),
        ]);
    }

    public function closeWithBalance(Request $request, Visit $visit): JsonResponse
    {
        abort_unless($request->user()->role === Role::Admin, 403);

        $data = $request->validate([
            'reason' => ['required', 'string', 'min:3', 'max:500'],
        ]);

        $updated = $this->billing->closeWithBalance($visit, $request->user(), $data['reason']);

        return response()->json([
            'data' => new VisitResource($updated),
        ]);
    }

    public function listMedicines(Request $request, Visit $visit): JsonResponse
    {
        $this->ensureBillingDesk($request);

        return response()->json([
            'data' => $this->billing->getMedicinesPayload($visit),
        ]);
    }

    public function handOverMedicines(Request $request, Visit $visit): JsonResponse
    {
        $this->ensureBillingDesk($request);

        $data = $request->validate([
            'item_ids' => ['nullable', 'array'],
            'item_ids.*' => ['integer'],
            'all' => ['sometimes', 'boolean'],
        ]);

        $result = $this->billing->handOverMedicines(
            $visit,
            $request->user(),
            $data['item_ids'] ?? null,
            (bool) ($data['all'] ?? false)
        );

        return response()->json([
            'data' => [
                'visit' => (new VisitResource($result['visit']))->resolve($request),
                'medicines' => $result['medicines'],
            ],
        ]);
    }

    public function markMedicineNotCollected(Request $request, PrescriptionItem $item): JsonResponse
    {
        $this->ensureBillingDesk($request);

        $data = $request->validate([
            'reason' => ['required', 'string', 'min:3', 'max:500'],
        ]);

        $result = $this->billing->markMedicineNotCollected($item, $request->user(), $data['reason']);

        return response()->json([
            'data' => [
                'visit' => (new VisitResource($result['visit']))->resolve($request),
                'medicines' => $result['medicines'],
            ],
        ]);
    }

    public function releaseMedicinesEarly(Request $request, Visit $visit): JsonResponse
    {
        abort_unless($request->user()->role === Role::Admin, 403);

        $data = $request->validate([
            'reason' => ['required', 'string', 'min:3', 'max:500'],
        ]);

        $updated = $this->billing->releaseMedicinesEarly($visit, $request->user(), $data['reason']);

        return response()->json([
            'data' => new VisitResource($updated),
        ]);
    }

    /**
     * Combined Visit Statement PDF (A4 or 80mm narrow thermal).
     * Allowed for Receptionist, Admin, and Accountant (403 Dentist).
     * Contains billing and payment details only — never clinical notes or diagnosis.
     */
    public function statementPdf(Request $request, Visit $visit): Response
    {
        abort_unless(
            in_array($request->user()->role, [Role::Admin, Role::Receptionist, Role::Accountant], true),
            403
        );

        $statement = $this->billing->buildStatementData($visit);
        $clinic = Setting::pluck('value', 'key')->all();
        $narrow = $request->query('format') === 'narrow';

        $pdf = Pdf::loadView('pdf.visit-statement', [
            'statement' => $statement,
            'clinic' => $clinic,
            'narrow' => $narrow,
        ]);

        if ($narrow) {
            $pdf->setPaper([0, 0, 226.77, 680]);
        } else {
            $pdf->setPaper('a4');
        }

        return $pdf->stream("visit-{$visit->id}-statement.pdf");
    }

    public function needsAttention(Request $request): JsonResponse
    {
        abort_unless($request->user()->role === Role::Admin, 403);

        $payload = $this->billing->needsAttention();

        return response()->json([
            'data' => $payload,
        ]);
    }
}
