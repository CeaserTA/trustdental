<?php

namespace App\Http\Controllers\Api\V1;

use App\Enums\Role;
use App\Http\Controllers\Controller;
use App\Models\Expense;
use App\Models\Invoice;
use App\Models\InvoiceItem;
use App\Models\Payment;
use App\Models\Visit;
use App\Support\ClinicTime;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class ReportController extends Controller
{
    private function ensureFinanceRole(Request $request): void
    {
        abort_unless(in_array($request->user()->role, [Role::Admin, Role::Accountant], true), 403);
    }

    public function profitLoss(Request $request): JsonResponse
    {
        $this->ensureFinanceRole($request);

        $clock = ClinicTime::today();
        $from = $request->query('from', $clock['month_start_date']);
        $to = $request->query('to', $clock['date']);
        [$fromUtc, $toUtc] = ClinicTime::rangeBoundsUtc($from, $to);

        $payments = Payment::query()
            ->whereHas('invoice', fn ($q) => $q->where('status', '!=', 'void'))
            ->whereBetween('paid_at', [$fromUtc->toDateTimeString(), $toUtc->toDateTimeString()])
            ->get();

        $expenses = Expense::query()
            ->with('category')
            ->whereDate('expense_date', '>=', $from)
            ->whereDate('expense_date', '<=', $to)
            ->get();

        $invoiceItems = InvoiceItem::query()
            ->with(['invoice', 'service'])
            ->whereHas('invoice', function ($q) use ($fromUtc, $toUtc) {
                $q->whereNotIn('status', [Invoice::STATUS_VOID, Invoice::STATUS_DRAFT, Invoice::STATUS_ABANDONED])
                    ->whereBetween('issued_at', [$fromUtc->toDateTimeString(), $toUtc->toDateTimeString()]);
            })
            ->get();

        $totalIncome = (int) $payments->sum('amount');
        $totalExpenses = (int) $expenses->sum('amount');
        $totalOutstanding = (int) Invoice::whereNotIn('status', [Invoice::STATUS_VOID, Invoice::STATUS_ABANDONED])
            ->where('balance', '>', 0)
            ->sum('balance');

        $byMethod = $payments->groupBy('method')->map(fn ($group, $method) => [
            'method' => $method,
            'count' => $group->count(),
            'total' => (int) $group->sum('amount'),
        ])->values()->all();

        $byService = $invoiceItems->groupBy(function (InvoiceItem $item) {
            if ($item->invoice?->invoice_type === Invoice::TYPE_CONSULTATION || $item->service?->item_type === 'consultation') {
                return 'Consultation';
            }
            if ($item->service?->item_type === 'medicine') {
                return 'Medicines';
            }

            return $item->service?->name ?: $item->description;
        })->map(fn ($group, $service) => [
            'service' => $service,
            'quantity' => (int) $group->sum('quantity'),
            'total' => (int) $group->sum(function (InvoiceItem $item) {
                $inv = $item->invoice;
                if ($inv && $inv->subtotal > 0 && $inv->discount_amount > 0) {
                    return (int) round($item->line_total - ($item->line_total * $inv->discount_amount / $inv->subtotal));
                }

                return (int) $item->line_total;
            }),
        ])->sortByDesc('total')->values()->all();

        $byExpenseCategory = $expenses->groupBy(fn ($e) => $e->category?->name ?? 'Uncategorized')
            ->map(fn ($group, $category) => [
                'category' => $category,
                'count' => $group->count(),
                'total' => (int) $group->sum('amount'),
            ])->sortByDesc('total')->values()->all();

        $dailyRevenue = $payments->groupBy(fn ($p) => $p->paid_at->setTimezone(ClinicTime::ZONE)->format('Y-m-d'))
            ->map(fn ($group, $date) => [
                'date' => $date,
                'paymentsCount' => $group->count(),
                'total' => (int) $group->sum('amount'),
            ])->sortBy('date')->values()->all();

        return response()->json([
            'data' => [
                'totalIncome' => $totalIncome,
                'totalExpenses' => $totalExpenses,
                'netIncome' => $totalIncome - $totalExpenses,
                'totalOutstanding' => $totalOutstanding,
                'byMethod' => $byMethod,
                'byService' => $byService,
                'byExpenseCategory' => $byExpenseCategory,
                'dailyRevenue' => $dailyRevenue,
            ],
        ]);
    }

    public function revenue(Request $request): JsonResponse
    {
        $summary = $this->profitLoss($request)->getData(true)['data'];

        return response()->json(['data' => $summary['dailyRevenue']]);
    }

    public function incomeByMethod(Request $request): JsonResponse
    {
        $summary = $this->profitLoss($request)->getData(true)['data'];

        return response()->json(['data' => $summary['byMethod']]);
    }

    public function incomeByService(Request $request): JsonResponse
    {
        $summary = $this->profitLoss($request)->getData(true)['data'];

        return response()->json(['data' => $summary['byService']]);
    }

    public function expensesByCategory(Request $request): JsonResponse
    {
        $summary = $this->profitLoss($request)->getData(true)['data'];

        return response()->json(['data' => $summary['byExpenseCategory']]);
    }

    public function outstandingBalances(Request $request): JsonResponse
    {
        $this->ensureFinanceRole($request);

        $rows = Invoice::query()
            ->with('patient')
            ->whereNotIn('status', [Invoice::STATUS_VOID, Invoice::STATUS_ABANDONED])
            ->where('balance', '>', 0)
            ->orderByDesc('balance')
            ->get()
            ->map(fn ($inv) => [
                'invoice_id' => $inv->id,
                'invoice_number' => $inv->invoice_number,
                'patient_id' => $inv->patient_id,
                'patient_name' => $inv->patient?->full_name ?? '',
                'patient_number' => $inv->patient?->patient_number ?? '',
                'due_date' => $inv->due_date?->format('Y-m-d'),
                'balance' => (int) $inv->balance,
            ]);

        return response()->json(['data' => $rows]);
    }

    public function dailyCashSummary(Request $request): JsonResponse
    {
        $this->ensureFinanceRole($request);
        $date = $request->query('date', ClinicTime::today()['date']);
        [$fromUtc, $toUtc] = ClinicTime::rangeBoundsUtc($date, $date);

        $payments = Payment::query()
            ->whereHas('invoice', fn ($q) => $q->where('status', '!=', 'void'))
            ->whereBetween('paid_at', [$fromUtc->toDateTimeString(), $toUtc->toDateTimeString()])
            ->get();

        $expenses = Expense::whereDate('expense_date', $date)->get();

        $cashIn = (int) $payments->where('method', 'cash')->sum('amount');
        $cashOut = (int) $expenses->where('payment_method', 'cash')->sum('amount');

        return response()->json([
            'data' => [
                'date' => $date,
                'total_collected' => (int) $payments->sum('amount'),
                'cash_collected' => $cashIn,
                'mobile_money_collected' => (int) $payments->where('method', 'mobile_money')->sum('amount'),
                'card_collected' => (int) $payments->where('method', 'card')->sum('amount'),
                'insurance_collected' => (int) $payments->where('method', 'insurance')->sum('amount'),
                'cash_expenses' => $cashOut,
                'net_cash_on_hand' => $cashIn - $cashOut,
            ],
        ]);
    }

    /**
     * Consultation exceptions report (insurance clearances and Admin waivers) for Admin & Accountant.
     */
    public function consultationExceptions(Request $request): JsonResponse
    {
        $this->ensureFinanceRole($request);

        $clock = ClinicTime::today();
        $from = $request->query('from', $clock['month_start_date']);
        $to = $request->query('to', $clock['date']);
        [$fromUtc, $toUtc] = ClinicTime::rangeBoundsUtc($from, $to);

        $visits = Visit::query()
            ->with(['patient', 'consultationInvoice', 'consultationClearedBy'])
            ->whereIn('consultation_cleared_via', [Visit::CLEARED_INSURANCE, Visit::CLEARED_WAIVER])
            ->whereNotNull('consultation_cleared_at')
            ->whereNotIn('status', [Visit::STATUS_CANCELLED, Visit::STATUS_LEFT_WITHOUT_BEING_SEEN])
            ->whereBetween('consultation_cleared_at', [$fromUtc->toDateTimeString(), $toUtc->toDateTimeString()])
            ->where(function ($q) {
                $q->where('consultation_cleared_via', Visit::CLEARED_WAIVER)
                    ->orWhere(function ($iq) {
                        $iq->where('consultation_cleared_via', Visit::CLEARED_INSURANCE)
                            ->whereHas('consultationInvoice', fn ($inv) => $inv->where('status', '!=', Invoice::STATUS_VOID));
                    });
            })
            ->orderByDesc('consultation_cleared_at')
            ->get();

        $rows = [];
        $insuranceCount = 0;
        $insuranceTotal = 0;
        $waiverCount = 0;
        $waiverTotal = 0;

        foreach ($visits as $visit) {
            $invoice = $visit->consultationInvoice;
            $amount = $invoice ? (int) $invoice->subtotal : 0;
            $method = $visit->consultation_cleared_via;

            if ($method === Visit::CLEARED_INSURANCE) {
                $insuranceCount++;
                $insuranceTotal += $amount;
                $detail = $invoice?->insurance_provider_name ?? 'Insurance';
            } else {
                $waiverCount++;
                $waiverTotal += $amount;
                $rawReason = $visit->status_reason ?? $invoice?->void_reason ?? '';
                $detail = preg_replace('/^Waived by Admin:\s*/i', '', (string) $rawReason);
            }

            $rows[] = [
                'visit_id' => $visit->id,
                'date' => $visit->consultation_cleared_at?->copy()->setTimezone(ClinicTime::ZONE)->toIso8601String(),
                'patient_id' => $visit->patient_id,
                'patient_name' => $visit->patient?->full_name ?? '',
                'patient_number' => $visit->patient?->patient_number ?? '',
                'invoice_id' => $invoice?->id,
                'invoice_number' => $invoice?->invoice_number,
                'amount' => $amount,
                'method' => $method,
                'detail' => $detail,
                'actor_id' => $visit->consultation_cleared_by,
                'actor_name' => $visit->consultationClearedBy?->name ?? '',
            ];
        }

        // Also count visits where consultation had an insurance split (co-pay > 0) cleared via patient payment
        $copayVisits = Visit::query()
            ->with('consultationInvoice')
            ->where('consultation_cleared_via', Visit::CLEARED_PAYMENT)
            ->whereNotNull('consultation_cleared_at')
            ->whereNotIn('status', [Visit::STATUS_CANCELLED, Visit::STATUS_LEFT_WITHOUT_BEING_SEEN])
            ->whereBetween('consultation_cleared_at', [$fromUtc->toDateTimeString(), $toUtc->toDateTimeString()])
            ->whereHas('consultationInvoice', fn ($inv) => $inv
                ->whereNotIn('status', [Invoice::STATUS_VOID, Invoice::STATUS_ABANDONED])
                ->where('insurance_amount', '>', 0))
            ->get();

        $copayCount = $copayVisits->count();
        $copayTotal = (int) $copayVisits->sum(fn (Visit $v) => (int) ($v->consultationInvoice?->insurance_amount ?? 0));

        return response()->json([
            'data' => [
                'from' => $from,
                'to' => $to,
                'rows' => $rows,
                'totals' => [
                    'insurance_count' => $insuranceCount,
                    'insurance_total' => $insuranceTotal,
                    'insurance_copay_count' => $copayCount,
                    'insurance_copay_total' => $copayTotal,
                    'waiver_count' => $waiverCount,
                    'waiver_total' => $waiverTotal,
                    'total_count' => $insuranceCount + $waiverCount,
                    'total_amount' => $insuranceTotal + $waiverTotal,
                ],
            ],
        ]);
    }
}
