<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('settings')) {
            return;
        }

        $exists = DB::table('settings')->where('key', 'booking_past_grace_minutes')->exists();
        if (! $exists) {
            DB::table('settings')->insert([
                'key' => 'booking_past_grace_minutes',
                'value' => '15',
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        }
    }

    public function down(): void
    {
        if (Schema::hasTable('settings')) {
            DB::table('settings')->where('key', 'booking_past_grace_minutes')->delete();
        }
    }
};
