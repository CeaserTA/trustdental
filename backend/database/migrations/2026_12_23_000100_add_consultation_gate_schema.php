<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('insurance_providers') && ! Schema::hasColumn('insurance_providers', 'covers_consultation')) {
            Schema::table('insurance_providers', function (Blueprint $table) {
                $table->boolean('covers_consultation')->default(true)->after('is_active');
            });
        }

        if (Schema::hasTable('invoices') && ! Schema::hasColumn('invoices', 'invoice_type')) {
            Schema::table('invoices', function (Blueprint $table) {
                $table->string('invoice_type', 32)->default('general')->after('visit_id');
                $table->index('invoice_type');
            });

            DB::table('invoices')
                ->whereNull('invoice_type')
                ->orWhere('invoice_type', '')
                ->update(['invoice_type' => 'general']);
        }

        if (Schema::hasTable('visits')) {
            Schema::table('visits', function (Blueprint $table) {
                if (! Schema::hasColumn('visits', 'consultation_required')) {
                    $table->boolean('consultation_required')->default(false)->after('status');
                }
                if (! Schema::hasColumn('visits', 'consultation_invoice_id')) {
                    $table->foreignId('consultation_invoice_id')
                        ->nullable()
                        ->after('consultation_required')
                        ->constrained('invoices')
                        ->nullOnDelete();
                }
                if (! Schema::hasColumn('visits', 'consultation_cleared_via')) {
                    $table->string('consultation_cleared_via', 32)->nullable()->after('consultation_invoice_id');
                }
                if (! Schema::hasColumn('visits', 'consultation_cleared_at')) {
                    $table->timestamp('consultation_cleared_at')->nullable()->after('consultation_cleared_via');
                }
                if (! Schema::hasColumn('visits', 'consultation_cleared_by')) {
                    $table->foreignId('consultation_cleared_by')
                        ->nullable()
                        ->after('consultation_cleared_at')
                        ->constrained('users')
                        ->nullOnDelete();
                }
                if (! Schema::hasColumn('visits', 'needs_admin_review')) {
                    $table->boolean('needs_admin_review')->default(false)->after('consultation_cleared_by');
                    $table->index('needs_admin_review');
                }
                if (! Schema::hasColumn('visits', 'review_note')) {
                    $table->text('review_note')->nullable()->after('needs_admin_review');
                }
                if (! Schema::hasColumn('visits', 'review_resolved_at')) {
                    $table->timestamp('review_resolved_at')->nullable()->after('review_note');
                }
                if (! Schema::hasColumn('visits', 'review_resolved_by')) {
                    $table->foreignId('review_resolved_by')
                        ->nullable()
                        ->after('review_resolved_at')
                        ->constrained('users')
                        ->nullOnDelete();
                }
                if (! Schema::hasColumn('visits', 'credited_from_visit_id')) {
                    $table->foreignId('credited_from_visit_id')
                        ->nullable()
                        ->after('review_resolved_by')
                        ->constrained('visits')
                        ->nullOnDelete();
                }
            });

            // Idempotent backfill: grandfather all existing visits (including open waiting_for_doctor / with_doctor)
            // so nothing in progress is blocked by this deployment.
            DB::table('visits')
                ->whereNull('consultation_cleared_via')
                ->update([
                    'consultation_required' => false,
                    'consultation_cleared_via' => 'not_required',
                ]);
        }

        if (! Schema::hasTable('waiver_requests')) {
            Schema::create('waiver_requests', function (Blueprint $table) {
                $table->id();
                $table->foreignId('visit_id')->constrained('visits')->cascadeOnDelete();
                $table->foreignId('requested_by')->constrained('users')->cascadeOnDelete();
                $table->text('reason');
                $table->string('status', 32)->default('pending');
                $table->foreignId('decided_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamp('decided_at')->nullable();
                $table->text('decision_note')->nullable();
                $table->timestamps();

                $table->index(['visit_id', 'status']);
                $table->index('status');
            });
        }

        if (Schema::hasTable('settings')) {
            $now = now();
            if (! DB::table('settings')->where('key', 'consultation_fee_required')->exists()) {
                DB::table('settings')->insert([
                    'key' => 'consultation_fee_required',
                    'value' => '1',
                    'created_at' => $now,
                    'updated_at' => $now,
                ]);
            }

            if (! DB::table('settings')->where('key', 'consultation_service_id')->exists()) {
                $consId = Schema::hasTable('services')
                    ? DB::table('services')->where('code', 'CONS-01')->value('id')
                    : null;

                DB::table('settings')->insert([
                    'key' => 'consultation_service_id',
                    'value' => $consId ? (string) $consId : '',
                    'created_at' => $now,
                    'updated_at' => $now,
                ]);
            }
        }
    }

    public function down(): void
    {
        if (Schema::hasTable('settings')) {
            DB::table('settings')->whereIn('key', ['consultation_fee_required', 'consultation_service_id'])->delete();
        }

        Schema::dropIfExists('waiver_requests');

        if (Schema::hasTable('visits')) {
            Schema::table('visits', function (Blueprint $table) {
                foreach (['credited_from_visit_id', 'review_resolved_by', 'consultation_cleared_by', 'consultation_invoice_id'] as $fk) {
                    if (Schema::hasColumn('visits', $fk)) {
                        $table->dropConstrainedForeignId($fk);
                    }
                }
                $dropCols = array_values(array_filter([
                    'consultation_required',
                    'consultation_cleared_via',
                    'consultation_cleared_at',
                    'needs_admin_review',
                    'review_note',
                    'review_resolved_at',
                ], fn ($col) => Schema::hasColumn('visits', $col)));
                if ($dropCols !== []) {
                    $table->dropColumn($dropCols);
                }
            });
        }

        if (Schema::hasTable('invoices') && Schema::hasColumn('invoices', 'invoice_type')) {
            Schema::table('invoices', function (Blueprint $table) {
                $table->dropIndex(['invoice_type']);
                $table->dropColumn('invoice_type');
            });
        }

        if (Schema::hasTable('insurance_providers') && Schema::hasColumn('insurance_providers', 'covers_consultation')) {
            Schema::table('insurance_providers', function (Blueprint $table) {
                $table->dropColumn('covers_consultation');
            });
        }
    }
};
