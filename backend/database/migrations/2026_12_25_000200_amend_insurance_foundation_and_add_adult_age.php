<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('insurer_service_rules') && Schema::hasColumn('insurer_service_rules', 'requires_preauth')) {
            Schema::table('insurer_service_rules', function (Blueprint $table) {
                $table->dropColumn('requires_preauth');
            });
        }

        if (Schema::hasTable('insurance_providers') && Schema::hasColumn('insurance_providers', 'requires_signed_form')) {
            Schema::table('insurance_providers', function (Blueprint $table) {
                $table->dropColumn('requires_signed_form');
            });
        }

        if (Schema::hasTable('settings')) {
            if (! DB::table('settings')->where('key', 'patient_adult_age')->exists()) {
                $now = now();
                DB::table('settings')->insert([
                    'key' => 'patient_adult_age',
                    'value' => '18',
                    'created_at' => $now,
                    'updated_at' => $now,
                ]);
            }
        }
    }

    public function down(): void
    {
        if (Schema::hasTable('settings')) {
            DB::table('settings')->where('key', 'patient_adult_age')->delete();
        }

        if (Schema::hasTable('insurance_providers') && ! Schema::hasColumn('insurance_providers', 'requires_signed_form')) {
            Schema::table('insurance_providers', function (Blueprint $table) {
                $table->boolean('requires_signed_form')->default(true)->after('covers_medicines');
            });
        }

        if (Schema::hasTable('insurer_service_rules') && ! Schema::hasColumn('insurer_service_rules', 'requires_preauth')) {
            Schema::table('insurer_service_rules', function (Blueprint $table) {
                $table->boolean('requires_preauth')->default(false)->after('coverage');
            });
        }
    }
};
