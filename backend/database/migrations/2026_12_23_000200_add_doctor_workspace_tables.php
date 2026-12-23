<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('services')) {
            Schema::table('services', function (Blueprint $table) {
                if (! Schema::hasColumn('services', 'item_type')) {
                    $table->string('item_type', 32)->default('service')->after('category');
                    $table->index('item_type');
                }
                if (! Schema::hasColumn('services', 'strength')) {
                    $table->string('strength', 80)->nullable()->after('item_type');
                }
                if (! Schema::hasColumn('services', 'unit')) {
                    $table->string('unit', 40)->nullable()->after('strength');
                }
                if (! Schema::hasColumn('services', 'out_of_stock')) {
                    $table->boolean('out_of_stock')->default(false)->after('is_active');
                }
            });

            // Idempotent backfill: every existing service defaults to 'service',
            // except the consultation service referenced by settings.consultation_service_id.
            DB::table('services')
                ->whereNull('item_type')
                ->orWhere('item_type', '')
                ->update(['item_type' => 'service']);

            $consultationServiceId = Schema::hasTable('settings')
                ? DB::table('settings')->where('key', 'consultation_service_id')->value('value')
                : null;

            if ($consultationServiceId !== null && $consultationServiceId !== '') {
                $updates = ['item_type' => 'consultation'];
                if (Schema::hasColumn('services', 'show_on_website')) {
                    $updates['show_on_website'] = false;
                }
                DB::table('services')->where('id', (int) $consultationServiceId)->update($updates);
            } else {
                $updates = ['item_type' => 'consultation'];
                if (Schema::hasColumn('services', 'show_on_website')) {
                    $updates['show_on_website'] = false;
                }
                DB::table('services')->where('code', 'CONS-01')->update($updates);
            }
        }

        if (! Schema::hasTable('visit_services')) {
            Schema::create('visit_services', function (Blueprint $table) {
                $table->id();
                $table->foreignId('visit_id')->constrained('visits')->cascadeOnDelete();
                $table->foreignId('service_id')->constrained('services');
                $table->string('description', 200);
                $table->string('tooth_number', 16)->nullable();
                $table->unsignedInteger('quantity')->default(1);
                $table->unsignedBigInteger('unit_price');
                $table->foreignId('treatment_plan_item_id')
                    ->nullable()
                    ->unique()
                    ->constrained('treatment_plan_items')
                    ->nullOnDelete();
                $table->foreignId('billed_invoice_id')
                    ->nullable()
                    ->constrained('invoices')
                    ->nullOnDelete();
                $table->foreignId('created_by')
                    ->nullable()
                    ->constrained('users')
                    ->nullOnDelete();
                $table->timestamps();
                $table->softDeletes();

                $table->index(['visit_id', 'deleted_at']);
            });
        }

        if (! Schema::hasTable('prescriptions')) {
            Schema::create('prescriptions', function (Blueprint $table) {
                $table->id();
                $table->foreignId('visit_id')->unique()->constrained('visits')->cascadeOnDelete();
                $table->foreignId('patient_id')->constrained('patients');
                $table->foreignId('dentist_id')->constrained('users');
                $table->text('notes')->nullable();
                $table->timestamp('printed_at')->nullable();
                $table->timestamps();
            });
        }

        if (! Schema::hasTable('prescription_items')) {
            Schema::create('prescription_items', function (Blueprint $table) {
                $table->id();
                $table->foreignId('prescription_id')->constrained('prescriptions')->cascadeOnDelete();
                $table->foreignId('service_id')->nullable()->constrained('services')->nullOnDelete();
                $table->string('medicine_name', 200);
                $table->string('strength', 80)->nullable();
                $table->string('unit', 40)->nullable();
                $table->string('dose', 120);
                $table->string('frequency', 120);
                $table->unsignedInteger('duration_days')->nullable();
                $table->unsignedInteger('quantity')->default(1);
                $table->text('instructions')->nullable();
                $table->boolean('supplied_by_clinic')->default(true);
                $table->unsignedBigInteger('unit_price')->default(0);
                $table->foreignId('billed_invoice_id')
                    ->nullable()
                    ->constrained('invoices')
                    ->nullOnDelete();
                $table->timestamp('handed_over_at')->nullable();
                $table->foreignId('handed_over_by')
                    ->nullable()
                    ->constrained('users')
                    ->nullOnDelete();
                $table->timestamps();

                $table->index('prescription_id');
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('prescription_items');
        Schema::dropIfExists('prescriptions');
        Schema::dropIfExists('visit_services');

        if (Schema::hasTable('services')) {
            Schema::table('services', function (Blueprint $table) {
                if (Schema::hasColumn('services', 'item_type')) {
                    $table->dropIndex(['item_type']);
                }
                $drop = array_values(array_filter(
                    ['item_type', 'strength', 'unit', 'out_of_stock'],
                    fn ($col) => Schema::hasColumn('services', $col)
                ));
                if ($drop !== []) {
                    $table->dropColumn($drop);
                }
            });
        }
    }
};
