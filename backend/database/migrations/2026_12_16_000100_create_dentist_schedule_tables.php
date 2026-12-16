<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('shift_templates', function (Blueprint $table) {
            $table->id();
            $table->string('name', 100)->unique();
            $table->string('start_time', 5);
            $table->string('end_time', 5);
            $table->timestamps();
        });

        Schema::table('users', function (Blueprint $table) {
            $table->string('schedule_mode', 16)->default('weekly')->after('role');
        });

        Schema::create('dentist_shifts', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $table->unsignedTinyInteger('weekday'); // 0 = Sun .. 6 = Sat
            $table->string('start_time', 5);
            $table->string('end_time', 5);
            $table->timestamps();

            $table->index(['user_id', 'weekday']);
        });

        Schema::create('roster_entries', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $table->date('date');
            $table->foreignId('shift_template_id')->nullable()->constrained('shift_templates')->nullOnDelete();
            $table->boolean('is_full_day')->default(false);
            $table->string('custom_start_time', 5)->nullable();
            $table->string('custom_end_time', 5)->nullable();
            $table->timestamps();

            $table->index(['user_id', 'date']);
        });

        Schema::create('dentist_time_off', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $table->dateTime('starts_at');
            $table->dateTime('ends_at');
            $table->string('type', 24)->default('leave'); // leave, sick, other
            $table->text('note')->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->index(['user_id', 'starts_at', 'ends_at']);
        });

        Schema::table('appointments', function (Blueprint $table) {
            $table->text('override_reason')->nullable()->after('notes');
            $table->foreignId('overridden_by')->nullable()->after('override_reason')->constrained('users')->nullOnDelete();
        });

        // Seed default shift templates
        $now = now();
        DB::table('shift_templates')->insert([
            ['name' => 'Morning', 'start_time' => '08:00', 'end_time' => '13:00', 'created_at' => $now, 'updated_at' => $now],
            ['name' => 'Afternoon', 'start_time' => '13:00', 'end_time' => '17:00', 'created_at' => $now, 'updated_at' => $now],
        ]);

        // Default allow_receptionist_override = 0
        if (! DB::table('settings')->where('key', 'allow_receptionist_override')->exists()) {
            DB::table('settings')->insert([
                'key' => 'allow_receptionist_override',
                'value' => '0',
                'created_at' => $now,
                'updated_at' => $now,
            ]);
        }

        // Migration safety: backfill every existing dentist with clinic working hours (Mon-Fri 08:00-17:00, Sat 09:00-13:00)
        $dentistIds = DB::table('users')->where('role', 'dentist')->pluck('id');
        $defaultWeekly = [
            ['weekday' => 1, 'start_time' => '08:00', 'end_time' => '17:00'],
            ['weekday' => 2, 'start_time' => '08:00', 'end_time' => '17:00'],
            ['weekday' => 3, 'start_time' => '08:00', 'end_time' => '17:00'],
            ['weekday' => 4, 'start_time' => '08:00', 'end_time' => '17:00'],
            ['weekday' => 5, 'start_time' => '08:00', 'end_time' => '17:00'],
            ['weekday' => 6, 'start_time' => '09:00', 'end_time' => '13:00'],
        ];

        $rows = [];
        foreach ($dentistIds as $dentistId) {
            foreach ($defaultWeekly as $shift) {
                $rows[] = [
                    'user_id' => $dentistId,
                    'weekday' => $shift['weekday'],
                    'start_time' => $shift['start_time'],
                    'end_time' => $shift['end_time'],
                    'created_at' => $now,
                    'updated_at' => $now,
                ];
            }
        }
        if ($rows !== []) {
            DB::table('dentist_shifts')->insert($rows);
        }
    }

    public function down(): void
    {
        Schema::table('appointments', function (Blueprint $table) {
            $table->dropConstrainedForeignId('overridden_by');
            $table->dropColumn('override_reason');
        });
        Schema::dropIfExists('dentist_time_off');
        Schema::dropIfExists('roster_entries');
        Schema::dropIfExists('dentist_shifts');
        Schema::table('users', function (Blueprint $table) {
            $table->dropColumn('schedule_mode');
        });
        Schema::dropIfExists('shift_templates');
        DB::table('settings')->where('key', 'allow_receptionist_override')->delete();
    }
};
