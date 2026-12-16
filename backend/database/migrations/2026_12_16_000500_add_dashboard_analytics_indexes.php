<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        $this->addIndexIfMissing('payments', 'payments_paid_at_index', ['paid_at']);
        $this->addIndexIfMissing('expenses', 'expenses_expense_date_index', ['expense_date']);
        $this->addIndexIfMissing('invoices', 'invoices_issued_at_index', ['issued_at']);
        $this->addIndexIfMissing('appointments', 'appointments_starts_at_status_index', ['starts_at', 'status']);
    }

    public function down(): void
    {
        $this->dropIndexIfExists('payments', 'payments_paid_at_index');
        $this->dropIndexIfExists('expenses', 'expenses_expense_date_index');
        $this->dropIndexIfExists('invoices', 'invoices_issued_at_index');
        $this->dropIndexIfExists('appointments', 'appointments_starts_at_status_index');
    }

    private function addIndexIfMissing(string $table, string $indexName, array $columns): void
    {
        if (! Schema::hasTable($table)) {
            return;
        }
        $existing = collect(Schema::getIndexes($table))->pluck('name')->all();
        if (in_array($indexName, $existing, true)) {
            return;
        }
        Schema::table($table, function (Blueprint $blueprint) use ($columns, $indexName) {
            $blueprint->index($columns, $indexName);
        });
    }

    private function dropIndexIfExists(string $table, string $indexName): void
    {
        if (! Schema::hasTable($table)) {
            return;
        }
        $existing = collect(Schema::getIndexes($table))->pluck('name')->all();
        if (! in_array($indexName, $existing, true)) {
            return;
        }
        Schema::table($table, function (Blueprint $blueprint) use ($indexName) {
            $blueprint->dropIndex($indexName);
        });
    }
};
