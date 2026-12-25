<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('insurance_providers')) {
            Schema::table('insurance_providers', function (Blueprint $table) {
                if (! Schema::hasColumn('insurance_providers', 'default_copay_percent')) {
                    $table->unsignedTinyInteger('default_copay_percent')->default(0)->after('covers_consultation');
                }
                if (! Schema::hasColumn('insurance_providers', 'covers_medicines')) {
                    $table->boolean('covers_medicines')->default(true)->after('default_copay_percent');
                }
                if (! Schema::hasColumn('insurance_providers', 'requires_signed_form')) {
                    $table->boolean('requires_signed_form')->default(true)->after('covers_medicines');
                }
                if (! Schema::hasColumn('insurance_providers', 'claim_submission_method')) {
                    $table->string('claim_submission_method', 32)->nullable()->after('requires_signed_form');
                }
                if (! Schema::hasColumn('insurance_providers', 'claim_email')) {
                    $table->string('claim_email', 150)->nullable()->after('claim_submission_method');
                }
                if (! Schema::hasColumn('insurance_providers', 'portal_url')) {
                    $table->string('portal_url', 255)->nullable()->after('claim_email');
                }
                if (! Schema::hasColumn('insurance_providers', 'payment_terms_days')) {
                    $table->unsignedInteger('payment_terms_days')->nullable()->after('portal_url');
                }
                if (! Schema::hasColumn('insurance_providers', 'claim_notes')) {
                    $table->text('claim_notes')->nullable()->after('payment_terms_days');
                }
            });
        }

        if (! Schema::hasTable('insurer_service_rules')) {
            Schema::create('insurer_service_rules', function (Blueprint $table) {
                $table->id();
                $table->foreignId('insurance_provider_id')->constrained('insurance_providers')->cascadeOnDelete();
                $table->foreignId('service_id')->nullable()->constrained('services')->cascadeOnDelete();
                $table->string('category', 80)->nullable();
                $table->string('coverage', 16)->default('covered');
                $table->boolean('requires_preauth')->default(false);
                $table->text('notes')->nullable();
                $table->timestamps();

                $table->unique(['insurance_provider_id', 'service_id'], 'isr_provider_service_unique');
                $table->unique(['insurance_provider_id', 'category'], 'isr_provider_category_unique');
            });
        }

        if (Schema::hasTable('patient_insurances')) {
            Schema::table('patient_insurances', function (Blueprint $table) {
                if (! Schema::hasColumn('patient_insurances', 'relationship_to_principal')) {
                    $table->string('relationship_to_principal', 24)->default('self')->after('coverage_notes');
                }
                if (! Schema::hasColumn('patient_insurances', 'principal_name')) {
                    $table->string('principal_name', 150)->nullable()->after('relationship_to_principal');
                }
                if (! Schema::hasColumn('patient_insurances', 'principal_member_number')) {
                    $table->string('principal_member_number', 100)->nullable()->after('principal_name');
                }
                if (! Schema::hasColumn('patient_insurances', 'employer_name')) {
                    $table->string('employer_name', 150)->nullable()->after('principal_member_number');
                }
                if (! Schema::hasColumn('patient_insurances', 'scheme_name')) {
                    $table->string('scheme_name', 150)->nullable()->after('employer_name');
                }
                if (! Schema::hasColumn('patient_insurances', 'valid_from')) {
                    $table->date('valid_from')->nullable()->after('scheme_name');
                }
                if (! Schema::hasColumn('patient_insurances', 'valid_to')) {
                    $table->date('valid_to')->nullable()->after('valid_from');
                }
                if (! Schema::hasColumn('patient_insurances', 'copay_percent_override')) {
                    $table->unsignedTinyInteger('copay_percent_override')->nullable()->after('valid_to');
                }
                if (! Schema::hasColumn('patient_insurances', 'verification_status')) {
                    $table->string('verification_status', 24)->default('unverified')->after('copay_percent_override');
                    $table->index('verification_status');
                }
                if (! Schema::hasColumn('patient_insurances', 'verified_by')) {
                    $table->foreignId('verified_by')->nullable()->after('verification_status')->constrained('users')->nullOnDelete();
                }
                if (! Schema::hasColumn('patient_insurances', 'verified_at')) {
                    $table->timestamp('verified_at')->nullable()->after('verified_by');
                }
                if (! Schema::hasColumn('patient_insurances', 'verification_note')) {
                    $table->text('verification_note')->nullable()->after('verified_at');
                }
            });

            // Idempotent backfill: existing rows default to 'unverified' and 'self'; nothing is deactivated.
            DB::table('patient_insurances')
                ->whereNull('verification_status')
                ->orWhere('verification_status', '')
                ->update(['verification_status' => 'unverified']);

            DB::table('patient_insurances')
                ->whereNull('relationship_to_principal')
                ->orWhere('relationship_to_principal', '')
                ->update(['relationship_to_principal' => 'self']);
        }

        if (Schema::hasTable('invoices')) {
            Schema::table('invoices', function (Blueprint $table) {
                if (! Schema::hasColumn('invoices', 'insurance_provider_id')) {
                    $table->foreignId('insurance_provider_id')
                        ->nullable()
                        ->after('insurance_provider_name')
                        ->constrained('insurance_providers')
                        ->nullOnDelete();
                }
                if (! Schema::hasColumn('invoices', 'patient_insurance_id')) {
                    $table->foreignId('patient_insurance_id')
                        ->nullable()
                        ->after('insurance_provider_id')
                        ->constrained('patient_insurances')
                        ->nullOnDelete();
                }
            });

            // Idempotent backfill: match invoices.insurance_provider_name to an exact, unique provider name.
            if (Schema::hasTable('insurance_providers')) {
                $providersByLowerName = [];
                foreach (DB::table('insurance_providers')->select('id', 'name')->get() as $provider) {
                    $key = mb_strtolower(trim((string) $provider->name));
                    if ($key !== '') {
                        $providersByLowerName[$key][] = (int) $provider->id;
                    }
                }

                $invoicesToMatch = DB::table('invoices')
                    ->whereNull('insurance_provider_id')
                    ->whereNotNull('insurance_provider_name')
                    ->where('insurance_provider_name', '!=', '')
                    ->select('id', 'insurance_provider_name')
                    ->get();

                foreach ($invoicesToMatch as $inv) {
                    $key = mb_strtolower(trim((string) $inv->insurance_provider_name));
                    if (isset($providersByLowerName[$key]) && count($providersByLowerName[$key]) === 1) {
                        DB::table('invoices')
                            ->where('id', $inv->id)
                            ->update(['insurance_provider_id' => $providersByLowerName[$key][0]]);
                    }
                }
            }
        }
    }

    public function down(): void
    {
        if (Schema::hasTable('invoices')) {
            Schema::table('invoices', function (Blueprint $table) {
                foreach (['patient_insurance_id', 'insurance_provider_id'] as $fk) {
                    if (Schema::hasColumn('invoices', $fk)) {
                        $table->dropConstrainedForeignId($fk);
                    }
                }
            });
        }

        if (Schema::hasTable('patient_insurances')) {
            Schema::table('patient_insurances', function (Blueprint $table) {
                if (Schema::hasColumn('patient_insurances', 'verified_by')) {
                    $table->dropConstrainedForeignId('verified_by');
                }
                if (Schema::hasColumn('patient_insurances', 'verification_status')) {
                    $table->dropIndex(['verification_status']);
                }
                $dropCols = array_values(array_filter([
                    'relationship_to_principal',
                    'principal_name',
                    'principal_member_number',
                    'employer_name',
                    'scheme_name',
                    'valid_from',
                    'valid_to',
                    'copay_percent_override',
                    'verification_status',
                    'verified_at',
                    'verification_note',
                ], fn ($c) => Schema::hasColumn('patient_insurances', $c)));
                if ($dropCols !== []) {
                    $table->dropColumn($dropCols);
                }
            });
        }

        Schema::dropIfExists('insurer_service_rules');

        if (Schema::hasTable('insurance_providers')) {
            Schema::table('insurance_providers', function (Blueprint $table) {
                $dropCols = array_values(array_filter([
                    'default_copay_percent',
                    'covers_medicines',
                    'requires_signed_form',
                    'claim_submission_method',
                    'claim_email',
                    'portal_url',
                    'payment_terms_days',
                    'claim_notes',
                ], fn ($c) => Schema::hasColumn('insurance_providers', $c)));
                if ($dropCols !== []) {
                    $table->dropColumn($dropCols);
                }
            });
        }
    }
};
