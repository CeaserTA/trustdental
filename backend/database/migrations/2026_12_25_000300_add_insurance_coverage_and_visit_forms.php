<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public const DEFAULT_DECLARATION_TEXT = 'I confirm that the personal and insurance details on this form are correct and that I received the services and medicines listed. I authorise Trust Dental to share this form and the treatment and billing information needed to process my claim with my insurer. I understand that I am responsible for any co-payment and for services or medicines my insurance does not cover.';

    public function up(): void
    {
        // 1. invoice_items: per-line coverage split columns
        if (Schema::hasTable('invoice_items')) {
            Schema::table('invoice_items', function (Blueprint $table) {
                if (! Schema::hasColumn('invoice_items', 'coverage_status')) {
                    $table->string('coverage_status', 24)->default('not_applicable')->after('line_total');
                }
                if (! Schema::hasColumn('invoice_items', 'insurer_amount')) {
                    $table->unsignedBigInteger('insurer_amount')->default(0)->after('coverage_status');
                }
                if (! Schema::hasColumn('invoice_items', 'patient_amount')) {
                    $table->unsignedBigInteger('patient_amount')->nullable()->after('insurer_amount');
                }
            });

            // Idempotent backfill: existing items without patient_amount get not_applicable, 0, line_total
            DB::table('invoice_items')
                ->whereNull('patient_amount')
                ->update([
                    'coverage_status' => 'not_applicable',
                    'insurer_amount' => 0,
                    'patient_amount' => DB::raw('line_total'),
                ]);
        }

        // 2. invoice_insurance: immutable billing-time policy snapshot (one row per insured invoice)
        if (! Schema::hasTable('invoice_insurance')) {
            Schema::create('invoice_insurance', function (Blueprint $table) {
                $table->id();
                $table->foreignId('invoice_id')->unique()->constrained('invoices')->cascadeOnDelete();
                $table->foreignId('patient_insurance_id')->nullable()->constrained('patient_insurances')->nullOnDelete();
                $table->foreignId('insurance_provider_id')->nullable()->constrained('insurance_providers')->nullOnDelete();
                $table->string('provider_name', 150);
                $table->string('member_number', 100)->nullable();
                $table->string('policy_number', 100)->nullable();
                $table->string('scheme_name', 150)->nullable();
                $table->string('employer_name', 150)->nullable();
                $table->string('principal_name', 150)->nullable();
                $table->string('principal_member_number', 100)->nullable();
                $table->string('relationship_to_principal', 32)->default('self');
                $table->unsignedTinyInteger('copay_percent')->nullable();
                $table->string('mode', 16)->default('computed'); // computed | manual
                $table->text('manual_reason')->nullable();
                $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamps();
            });
        }

        // 3. visits: chosen insurance policy, card-seen check, and consultation co-pay clearance note
        if (Schema::hasTable('visits')) {
            Schema::table('visits', function (Blueprint $table) {
                if (! Schema::hasColumn('visits', 'patient_insurance_id')) {
                    $table->foreignId('patient_insurance_id')
                        ->nullable()
                        ->after('consultation_cleared_by')
                        ->constrained('patient_insurances')
                        ->nullOnDelete();
                }
                if (! Schema::hasColumn('visits', 'insurance_card_seen_by')) {
                    $table->foreignId('insurance_card_seen_by')
                        ->nullable()
                        ->after('patient_insurance_id')
                        ->constrained('users')
                        ->nullOnDelete();
                }
                if (! Schema::hasColumn('visits', 'insurance_card_seen_at')) {
                    $table->timestamp('insurance_card_seen_at')->nullable()->after('insurance_card_seen_by');
                }
                if (! Schema::hasColumn('visits', 'consultation_cleared_note')) {
                    $table->string('consultation_cleared_note', 255)->nullable()->after('consultation_cleared_by');
                }
            });
        }

        // 4. insurance_visit_forms: printable & signable claim confirmation form per visit
        // Non-unique visit_id index allows keeping voided forms for audit while generating a replacement.
        if (! Schema::hasTable('insurance_visit_forms')) {
            Schema::create('insurance_visit_forms', function (Blueprint $table) {
                $table->id();
                $table->foreignId('visit_id')->constrained('visits')->cascadeOnDelete();
                $table->string('form_number', 32)->unique();
                $table->foreignId('patient_insurance_id')->nullable()->constrained('patient_insurances')->nullOnDelete();
                $table->string('status', 24)->default('pending_signature'); // pending_signature | signed | void
                $table->foreignId('generated_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamp('generated_at')->nullable();
                $table->json('snapshot');
                $table->timestamp('signed_at')->nullable();
                $table->string('signer_type', 16)->nullable(); // patient | guardian
                $table->string('guardian_name', 150)->nullable();
                $table->string('guardian_relationship', 80)->nullable();
                $table->string('guardian_phone', 32)->nullable();
                $table->foreignId('signature_received_by')->nullable()->constrained('users')->nullOnDelete();
                $table->string('scan_path', 255)->nullable();
                $table->string('scan_mime', 100)->nullable();
                $table->unsignedBigInteger('scan_size')->nullable();
                $table->text('void_reason')->nullable();
                $table->foreignId('voided_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamp('voided_at')->nullable();
                $table->timestamps();

                $table->index(['visit_id', 'status'], 'ivf_visit_status_idx');
            });
        }

        // 5. settings: insurance declaration text & version
        if (Schema::hasTable('settings')) {
            $now = now();
            DB::table('settings')->insertOrIgnore([
                [
                    'key' => 'insurance_declaration_text',
                    'value' => self::DEFAULT_DECLARATION_TEXT,
                    'created_at' => $now,
                    'updated_at' => $now,
                ],
                [
                    'key' => 'insurance_declaration_version',
                    'value' => '1',
                    'created_at' => $now,
                    'updated_at' => $now,
                ],
            ]);
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('insurance_visit_forms');

        if (Schema::hasTable('visits')) {
            Schema::table('visits', function (Blueprint $table) {
                if (Schema::hasColumn('visits', 'insurance_card_seen_at')) {
                    $table->dropColumn('insurance_card_seen_at');
                }
                if (Schema::hasColumn('visits', 'insurance_card_seen_by')) {
                    $table->dropConstrainedForeignId('insurance_card_seen_by');
                }
                if (Schema::hasColumn('visits', 'patient_insurance_id')) {
                    $table->dropConstrainedForeignId('patient_insurance_id');
                }
                if (Schema::hasColumn('visits', 'consultation_cleared_note')) {
                    $table->dropColumn('consultation_cleared_note');
                }
            });
        }

        Schema::dropIfExists('invoice_insurance');

        if (Schema::hasTable('invoice_items')) {
            Schema::table('invoice_items', function (Blueprint $table) {
                foreach (['patient_amount', 'insurer_amount', 'coverage_status'] as $col) {
                    if (Schema::hasColumn('invoice_items', $col)) {
                        $table->dropColumn($col);
                    }
                }
            });
        }

        if (Schema::hasTable('settings')) {
            DB::table('settings')
                ->whereIn('key', ['insurance_declaration_text', 'insurance_declaration_version'])
                ->delete();
        }
    }
};
