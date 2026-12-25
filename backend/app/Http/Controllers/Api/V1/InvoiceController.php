<?php

namespace App\Http\Controllers\Api\V1;

use App\Enums\Role;
use App\Http\Controllers\Controller;
use App\Http\Resources\InvoiceResource;
use App\Http\Resources\PaymentResource;
use App\Models\Invoice;
use App\Models\PatientInsurance;
use App\Models\Payment;
use App\Models\Setting;
use App\Services\CoverageCalculator;
use App\Services\InvoiceService;
use Barryvdh\DomPDF\Facade\Pdf;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Validation\Rule;

class InvoiceController extends Controller
{
    public function __construct(
        private readonly InvoiceService $invoices,
        private readonly ?CoverageCalculator $coverageCalculator = null,
    ) {}

    private function coverage(): CoverageCalculator
    {
        return $this->coverageCalculator ?? app(CoverageCalculator::class);
    }

    public function index(Request $request): JsonResponse
    {
        abort_unless($request->user()->role->canViewBilling(), 403);

        $query = Invoice::query()->with(['patient', 'items', 'payments.receivedBy', 'insuranceSnapshot']);

        if ($search = trim((string) $request->query('search', ''))) {
            $query->where(function ($q) use ($search) {
                $q->where('invoice_number', 'like', "%{$search}%")
                    ->orWhereHas('patient', function ($pq) use ($search) {
                        $pq->where('first_name', 'like', "%{$search}%")
                            ->orWhere('last_name', 'like', "%{$search}%")
                            ->orWhere('patient_number', 'like', "%{$search}%");
                    });
            });
        }
        if ($patientId = $request->query('patient_id')) {
            $query->where('patient_id', (int) $patientId);
        }
        if (($status = $request->query('status')) && $status !== 'all') {
            $query->where('status', $status);
        }
        if (($invoiceType = $request->query('invoice_type')) && $invoiceType !== 'all') {
            $query->where('invoice_type', $invoiceType);
        }
        if (filter_var($request->query('outstanding_only'), FILTER_VALIDATE_BOOLEAN)) {
            $query->whereNotIn('status', [Invoice::STATUS_VOID, Invoice::STATUS_ABANDONED])
                ->where('balance', '>', 0);
        }
        if (filter_var($request->query('insured_only'), FILTER_VALIDATE_BOOLEAN)) {
            $query->where('insurance_amount', '>', 0);
        }

        $query->orderByDesc('issued_at');

        $perPage = min(max((int) $request->query('per_page', 20), 1), 100);
        $paginator = $query->paginate($perPage);

        return response()->json([
            'data' => InvoiceResource::collection($paginator->items())->resolve($request),
            'meta' => [
                'current_page' => $paginator->currentPage(),
                'per_page' => $paginator->perPage(),
                'total' => $paginator->total(),
                'last_page' => $paginator->lastPage(),
            ],
        ]);
    }

    public function previewCoverage(Request $request): JsonResponse
    {
        abort_unless(
            in_array($request->user()->role, [Role::Admin, Role::Receptionist, Role::Accountant], true),
            403
        );

        $data = $request->validate([
            'patient_id' => ['required', 'integer', 'exists:patients,id'],
            'patient_insurance_id' => ['nullable', 'integer', 'exists:patient_insurances,id'],
            'discount_amount' => ['nullable', 'integer', 'min:0'],
            'items' => ['required', 'array', 'min:1'],
            'items.*.service_id' => ['nullable', 'integer', 'exists:services,id'],
            'items.*.description' => ['required', 'string', 'max:255'],
            'items.*.quantity' => ['required', 'integer', 'min:1'],
            'items.*.unit_price' => ['required', 'integer', 'min:0'],
        ]);

        $discount = (int) ($data['discount_amount'] ?? 0);
        if (empty($data['patient_insurance_id'])) {
            return response()->json([
                'data' => $this->coverage()->calculateSelfPay($data['items'], $discount),
            ]);
        }

        $policy = PatientInsurance::with('provider')
            ->where('id', (int) $data['patient_insurance_id'])
            ->where('patient_id', (int) $data['patient_id'])
            ->first();

        if (! $policy) {
            return response()->json([
                'message' => 'The selected patient insurance policy does not belong to this patient.',
            ], 422);
        }

        return response()->json([
            'data' => $this->coverage()->calculate($policy, $data['items'], $discount),
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        abort_unless(
            in_array($request->user()->role, [Role::Admin, Role::Receptionist, Role::Accountant], true),
            403
        );

        $data = $request->validate([
            'patient_id' => ['required', 'integer', 'exists:patients,id'],
            'visit_id' => ['nullable', 'integer', 'exists:visits,id'],
            'invoice_type' => ['sometimes', Rule::in(Invoice::TYPES)],
            'due_date' => ['nullable', 'date'],
            'discount_amount' => ['nullable', 'integer', 'min:0'],
            'discount_reason' => ['nullable', 'string', 'max:255'],
            'apply_insurance' => ['sometimes', 'boolean'],
            'insurance_mode' => ['nullable', 'string', 'in:computed,manual'],
            'manual_reason' => ['nullable', 'string', 'max:500'],
            'insurance_amount' => ['nullable', 'integer', 'min:0'],
            'insurance_provider_name' => ['nullable', 'string', 'max:150'],
            'insurance_provider_id' => ['nullable', 'integer', 'exists:insurance_providers,id'],
            'patient_insurance_id' => ['nullable', 'integer', 'exists:patient_insurances,id'],
            'items' => ['required', 'array', 'min:1'],
            'items.*.service_id' => ['nullable', 'integer', 'exists:services,id'],
            'items.*.treatment_plan_item_id' => ['nullable', 'integer', 'exists:treatment_plan_items,id'],
            'items.*.description' => ['required', 'string', 'max:255'],
            'items.*.tooth_number' => ['nullable', 'string', 'max:32'],
            'items.*.quantity' => ['required', 'integer', 'min:1'],
            'items.*.unit_price' => ['required', 'integer', 'min:0'],
        ]);

        $invoice = $this->invoices->create($request->user(), $data);

        return response()->json(['data' => new InvoiceResource($invoice)], 201);
    }

    public function show(Request $request, Invoice $invoice): JsonResponse
    {
        abort_unless($request->user()->role->canViewBilling(), 403);

        return response()->json([
            'data' => new InvoiceResource($invoice->load(['patient', 'items', 'payments.receivedBy', 'insuranceSnapshot'])),
        ]);
    }

    public function void(Request $request, Invoice $invoice): JsonResponse
    {
        abort_unless(in_array($request->user()->role, [Role::Admin, Role::Accountant], true), 403);

        $data = $request->validate([
            'reason' => ['required', 'string', 'min:3', 'max:500'],
        ]);

        $voided = $this->invoices->voidInvoice($request->user(), $invoice, $data['reason']);

        return response()->json(['data' => new InvoiceResource($voided)]);
    }

    public function pdf(Request $request, Invoice $invoice): Response
    {
        abort_unless($request->user()->role->canViewBilling(), 403);

        $invoice->load(['patient', 'items', 'payments.receivedBy', 'insuranceSnapshot']);
        $clinic = Setting::pluck('value', 'key')->all();

        $pdf = Pdf::loadView('pdf.invoice', [
            'invoice' => $invoice,
            'clinic' => $clinic,
        ])->setPaper('a4');

        return $pdf->stream("{$invoice->invoice_number}.pdf");
    }

    public function recordPayment(Request $request, Invoice $invoice): JsonResponse
    {
        abort_unless(
            in_array($request->user()->role, [Role::Admin, Role::Receptionist, Role::Accountant], true),
            403
        );

        if ($request->input('method') === 'insurance') {
            return response()->json([
                'message' => 'Insurer payments are recorded as insurer remittances.',
                'errors' => [
                    'method' => ['Insurer payments are recorded as insurer remittances.'],
                ],
            ], 422);
        }

        $data = $request->validate([
            'amount' => ['required', 'integer', 'min:1'],
            'method' => ['required', Rule::in(Payment::METHODS)],
            'reference' => ['nullable', 'string', 'max:120'],
            'paid_at' => ['nullable', 'date'],
            'notes' => ['nullable', 'string'],
        ]);

        $result = $this->invoices->recordPayment($request->user(), $invoice, $data);

        return response()->json([
            'data' => [
                'invoice' => (new InvoiceResource($result['invoice']))->resolve($request),
                'payment' => (new PaymentResource($result['payment']))->resolve($request),
            ],
        ], 201);
    }

    public function listPayments(Request $request): JsonResponse
    {
        abort_unless(
            in_array($request->user()->role, [Role::Admin, Role::Receptionist, Role::Accountant], true),
            403
        );

        $query = Payment::query()->with('receivedBy')->orderByDesc('paid_at');
        if ($from = $request->query('from')) {
            $query->whereDate('paid_at', '>=', $from);
        }
        if ($to = $request->query('to')) {
            $query->whereDate('paid_at', '<=', $to);
        }
        if ($method = $request->query('method')) {
            $query->where('method', $method);
        }
        if ($patientId = $request->query('patient_id')) {
            $query->where('patient_id', (int) $patientId);
        }

        $paginator = $query->paginate(min(max((int) $request->query('per_page', 25), 1), 100));

        return response()->json([
            'data' => PaymentResource::collection($paginator->items())->resolve($request),
            'meta' => [
                'current_page' => $paginator->currentPage(),
                'per_page' => $paginator->perPage(),
                'total' => $paginator->total(),
                'last_page' => $paginator->lastPage(),
            ],
        ]);
    }

    public function reversePayment(Request $request, Payment $payment): JsonResponse
    {
        abort_unless(in_array($request->user()->role, [Role::Admin, Role::Accountant], true), 403);

        $data = $request->validate([
            'reason' => ['required', 'string', 'min:3', 'max:500'],
        ]);

        $invoice = $this->invoices->reversePayment($request->user(), $payment, $data['reason']);

        return response()->json(['data' => new InvoiceResource($invoice)]);
    }

    public function receiptPdf(Request $request, Payment $payment): Response
    {
        abort_unless($request->user()->role->canViewBilling(), 403);

        $payment->load(['invoice', 'patient', 'receivedBy']);
        $clinic = Setting::pluck('value', 'key')->all();
        $narrow = $request->query('format') === 'narrow';

        $pdf = Pdf::loadView('pdf.receipt', [
            'payment' => $payment,
            'clinic' => $clinic,
            'narrow' => $narrow,
        ]);

        if ($narrow) {
            // 80mm thermal receipt width (~226.77pt)
            $pdf->setPaper([0, 0, 226.77, 500]);
        } else {
            $pdf->setPaper('a4');
        }

        return $pdf->stream("{$payment->receipt_number}.pdf");
    }
}
