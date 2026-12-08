<?php

namespace App\Http\Controllers\Api\V1;

use App\Enums\Role;
use App\Http\Controllers\Controller;
use App\Http\Resources\ExpenseResource;
use App\Models\Expense;
use App\Models\ExpenseCategory;
use App\Models\Payment;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class ExpenseController extends Controller
{
    public function categories(Request $request): JsonResponse
    {
        abort_unless(in_array($request->user()->role, [Role::Admin, Role::Accountant], true), 403);

        return response()->json(['data' => ExpenseCategory::orderBy('name')->get()]);
    }

    public function storeCategory(Request $request): JsonResponse
    {
        abort_unless(in_array($request->user()->role, [Role::Admin, Role::Accountant], true), 403);

        $data = $request->validate([
            'name' => ['required', 'string', 'max:120', 'unique:expense_categories,name'],
        ]);

        return response()->json(['data' => ExpenseCategory::create($data)], 201);
    }

    public function index(Request $request): JsonResponse
    {
        abort_unless(in_array($request->user()->role, [Role::Admin, Role::Accountant], true), 403);

        $query = Expense::query()->with(['category', 'recordedBy']);

        if ($from = $request->query('from')) {
            $query->whereDate('expense_date', '>=', $from);
        }
        if ($to = $request->query('to')) {
            $query->whereDate('expense_date', '<=', $to);
        }
        if ($categoryId = $request->query('expense_category_id')) {
            $query->where('expense_category_id', (int) $categoryId);
        }
        if ($method = $request->query('payment_method')) {
            $query->where('payment_method', $method);
        }
        if ($search = trim((string) $request->query('search', ''))) {
            $query->where('description', 'like', "%{$search}%");
        }

        $expenses = $query->orderByDesc('expense_date')->orderByDesc('id')->get();

        return response()->json([
            'data' => ExpenseResource::collection($expenses)->resolve($request),
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        abort_unless(in_array($request->user()->role, [Role::Admin, Role::Accountant], true), 403);

        $data = $request->validate([
            'expense_category_id' => ['required', 'integer', 'exists:expense_categories,id'],
            'description' => ['required', 'string', 'max:255'],
            'amount' => ['required', 'integer', 'min:1'],
            'expense_date' => ['required', 'date'],
            'payment_method' => ['required', Rule::in(Payment::METHODS)],
            'reference' => ['nullable', 'string', 'max:120'],
        ]);

        $expense = Expense::create([
            ...$data,
            'recorded_by' => $request->user()->id,
        ]);

        return response()->json([
            'data' => new ExpenseResource($expense->load(['category', 'recordedBy'])),
        ], 201);
    }

    public function update(Request $request, Expense $expense): JsonResponse
    {
        abort_unless(in_array($request->user()->role, [Role::Admin, Role::Accountant], true), 403);

        $data = $request->validate([
            'expense_category_id' => ['sometimes', 'required', 'integer', 'exists:expense_categories,id'],
            'description' => ['sometimes', 'required', 'string', 'max:255'],
            'amount' => ['sometimes', 'required', 'integer', 'min:1'],
            'expense_date' => ['sometimes', 'required', 'date'],
            'payment_method' => ['sometimes', 'required', Rule::in(Payment::METHODS)],
            'reference' => ['nullable', 'string', 'max:120'],
        ]);

        $expense->update($data);

        return response()->json([
            'data' => new ExpenseResource($expense->fresh()->load(['category', 'recordedBy'])),
        ]);
    }

    public function destroy(Request $request, Expense $expense): JsonResponse
    {
        abort_unless(in_array($request->user()->role, [Role::Admin, Role::Accountant], true), 403);

        $expense->delete();

        return response()->json(null, 204);
    }
}
