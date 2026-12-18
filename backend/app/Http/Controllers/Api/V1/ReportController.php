<?php

namespace App\Http\Controllers\Api\V1;

use App\Enums\Role;
use App\Http\Controllers\Controller;
use App\Models\Expense;
use App\Models\Invoice;
use App\Models\InvoiceItem;
use App\Models\Payment;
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
            ->whereHas('invoice', function ($q) use ($fromUtc, $toUtc) {
                $q->where('status', '!=', 'void')
                    ->whereBetween('issued_at', [$fromUtc->toDateTimeString(), $toUtc->toDateTimeString()]);
            })
            ->get();

        $totalIncome = (int) $payments->sum('amount');
        $totalExpenses = (int) $expenses->sum('amount');
        $totalOutstanding = (int) Invoice::where('status', '!=', 'void')->where('balance', '>', 0)->sum('balance');

        $byMethod = $payments->groupBy('method')->map(fn ($group, $method) => [
            'method' => $method,
            'count' => $group->count(),
            'total' => (int) $group->sum('amount'),
        ])->values()->all();

        $byService = $invoiceItems->groupBy('description')->map(fn ($group, $service) => [
            'service' => $service,
            'quantity' => (int) $group->sum('quantity'),
            'total' => (int) $group->sum('line_total'),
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
            ->where('status', '!=', 'void')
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
}
