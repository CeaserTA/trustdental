<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('patients', function (Blueprint $table) {
            $table->string('registration_source', 24)->default('walk_in')->after('registered_by');
            $table->index('registration_source');
        });

        // Backfill existing patients as walk_in
        DB::table('patients')->whereNull('registration_source')->update(['registration_source' => 'walk_in']);

        // Default recall_months setting = 6
        if (! DB::table('settings')->where('key', 'recall_months')->exists()) {
            $now = now();
            DB::table('settings')->insert([
                'key' => 'recall_months',
                'value' => '6',
                'created_at' => $now,
                'updated_at' => $now,
            ]);
        }
    }

    public function down(): void
    {
        Schema::table('patients', function (Blueprint $table) {
            $table->dropIndex(['registration_source']);
            $table->dropColumn('registration_source');
        });

        DB::table('settings')->where('key', 'recall_months')->delete();
    }
};
