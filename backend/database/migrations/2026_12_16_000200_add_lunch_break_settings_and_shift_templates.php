<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    public function up(): void
    {
        $now = now();

        $defaults = [
            'lunch_break_enabled' => '1',
            'lunch_break_start' => '13:00',
            'lunch_break_end' => '14:00',
        ];

        foreach ($defaults as $key => $value) {
            if (! DB::table('settings')->where('key', $key)->exists()) {
                DB::table('settings')->insert([
                    'key' => $key,
                    'value' => $value,
                    'created_at' => $now,
                    'updated_at' => $now,
                ]);
            }
        }

        // Shift templates: update Afternoon only if untouched default (13:00-17:00); add Full day if missing.
        DB::table('shift_templates')
            ->where('name', 'Afternoon')
            ->where('start_time', '13:00')
            ->where('end_time', '17:00')
            ->update([
                'start_time' => '14:00',
                'updated_at' => $now,
            ]);

        if (! DB::table('shift_templates')->where('name', 'Full day')->exists()) {
            DB::table('shift_templates')->insert([
                'name' => 'Full day',
                'start_time' => '08:00',
                'end_time' => '17:00',
                'created_at' => $now,
                'updated_at' => $now,
            ]);
        }
    }

    public function down(): void
    {
        DB::table('settings')
            ->whereIn('key', ['lunch_break_enabled', 'lunch_break_start', 'lunch_break_end'])
            ->delete();
    }
};
