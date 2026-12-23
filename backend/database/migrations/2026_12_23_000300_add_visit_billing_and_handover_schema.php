<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('visits')) {
            Schema::table('visits', function (Blueprint $table) {
                if (! Schema::hasColumn('visits', 'billing_issued_at')) {
                    $table->dateTime('billing_issued_at')->nullable()->after('sent_to_billing_at');
                }
                if (! Schema::hasColumn('visits', 'billing_issued_by')) {
                    $table->foreignId('billing_issued_by')
                        ->nullable()
                        ->after('billing_issued_at')
                        ->constrained('users')
                        ->nullOnDelete();
                }
                if (! Schema::hasColumn('visits', 'closed_with_balance')) {
                    $table->boolean('closed_with_balance')->default(false)->after('completed_at');
                }
                if (! Schema::hasColumn('visits', 'closed_with_balance_reason')) {
                    $table->string('closed_with_balance_reason', 500)->nullable()->after('closed_with_balance');
                }
                if (! Schema::hasColumn('visits', 'medicine_released_early_by')) {
                    $table->foreignId('medicine_released_early_by')
                        ->nullable()
                        ->after('closed_with_balance_reason')
                        ->constrained('users')
                        ->nullOnDelete();
                }
                if (! Schema::hasColumn('visits', 'medicine_released_early_reason')) {
                    $table->string('medicine_released_early_reason', 500)->nullable()->after('medicine_released_early_by');
                }
                if (! Schema::hasColumn('visits', 'returned_to_doctor_count')) {
                    $table->unsignedInteger('returned_to_doctor_count')->default(0)->after('medicine_released_early_reason');
                }
            });
        }

        if (Schema::hasTable('prescription_items')) {
            Schema::table('prescription_items', function (Blueprint $table) {
                if (! Schema::hasColumn('prescription_items', 'collection_status')) {
                    $table->string('collection_status', 32)->default('pending')->after('billed_invoice_id')->index();
                }
                if (! Schema::hasColumn('prescription_items', 'not_collected_reason')) {
                    $table->string('not_collected_reason', 500)->nullable()->after('handed_over_by');
                }
                if (! Schema::hasColumn('prescription_items', 'not_collected_by')) {
                    $table->foreignId('not_collected_by')
                        ->nullable()
                        ->after('not_collected_reason')
                        ->constrained('users')
                        ->nullOnDelete();
                }
            });

            DB::table('prescription_items')
                ->whereNull('collection_status')
                ->orWhere('collection_status', '')
                ->update(['collection_status' => 'pending']);
        }

        // Part 1 backfill: consultation invoices that were marked 'paid' with partial payment
        // when the patient left without being seen (or flagged needs_admin_review) become 'abandoned'.
        if (Schema::hasTable('invoices') && Schema::hasTable('visits') && Schema::hasColumn('invoices', 'invoice_type')) {
            $abandonedIds = DB::table('invoices')
                ->whereNull('invoices.deleted_at')
                ->where('invoices.invoice_type', 'consultation')
                ->where('invoices.status', 'paid')
                ->whereColumn('invoices.amount_paid', '<', 'invoices.total')
                ->whereExists(function ($sub) {
                    $sub->selectRaw('1')
                        ->from('visits')
                        ->whereNull('visits.deleted_at')
                        ->where(function ($link) {
                            $link->whereColumn('visits.consultation_invoice_id', 'invoices.id')
                                ->orWhereColumn('visits.id', 'invoices.visit_id');
                        })
                        ->where(function ($flag) {
                            $flag->where('visits.needs_admin_review', true)
                                ->orWhere('visits.status', 'left_without_being_seen');
                        });
                })
                ->pluck('invoices.id')
                ->all();

            if (! empty($abandonedIds)) {
                DB::table('invoices')
                    ->whereIn('id', $abandonedIds)
                    ->update([
                        'status' => 'abandoned',
                        'balance' => 0,
                    ]);
            }
        }
    }

    public function down(): void
    {
        if (Schema::hasTable('prescription_items')) {
            Schema::table('prescription_items', function (Blueprint $table) {
                if (Schema::hasColumn('prescription_items', 'not_collected_by')) {
                    $table->dropConstrainedForeignId('not_collected_by');
                }
                if (Schema::hasColumn('prescription_items', 'not_collected_reason')) {
                    $table->dropColumn('not_collected_reason');
                }
                if (Schema::hasColumn('prescription_items', 'collection_status')) {
                    $table->dropColumn('collection_status');
                }
            });
        }

        if (Schema::hasTable('visits')) {
            Schema::table('visits', function (Blueprint $table) {
                if (Schema::hasColumn('visits', 'returned_to_doctor_count')) {
                    $table->dropColumn('returned_to_doctor_count');
                }
                if (Schema::hasColumn('visits', 'medicine_released_early_reason')) {
                    $table->dropColumn('medicine_released_early_reason');
                }
                if (Schema::hasColumn('visits', 'medicine_released_early_by')) {
                    $table->dropConstrainedForeignId('medicine_released_early_by');
                }
                if (Schema::hasColumn('visits', 'closed_with_balance_reason')) {
                    $table->dropColumn('closed_with_balance_reason');
                }
                if (Schema::hasColumn('visits', 'closed_with_balance')) {
                    $table->dropColumn('closed_with_balance');
                }
                if (Schema::hasColumn('visits', 'billing_issued_by')) {
                    $table->dropConstrainedForeignId('billing_issued_by');
                }
                if (Schema::hasColumn('visits', 'billing_issued_at')) {
                    $table->dropColumn('billing_issued_at');
                }
            });
        }
    }
};
