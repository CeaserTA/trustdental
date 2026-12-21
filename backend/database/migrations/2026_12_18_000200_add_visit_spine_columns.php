<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('visits', function (Blueprint $table) {
            if (! Schema::hasColumn('visits', 'status')) {
                $table->string('status', 40)->default('waiting_for_doctor')->after('dentist_id')->index();
            }
            if (! Schema::hasColumn('visits', 'source')) {
                $table->string('source', 20)->default('appointment')->after('status')->index();
            }
            if (! Schema::hasColumn('visits', 'previous_appointment_status')) {
                $table->string('previous_appointment_status', 32)->nullable()->after('source');
            }
            if (! Schema::hasColumn('visits', 'checked_in_at')) {
                $table->dateTime('checked_in_at')->nullable()->after('visited_at')->index();
            }
            if (! Schema::hasColumn('visits', 'started_at')) {
                $table->dateTime('started_at')->nullable()->after('checked_in_at');
            }
            if (! Schema::hasColumn('visits', 'sent_to_billing_at')) {
                $table->dateTime('sent_to_billing_at')->nullable()->after('started_at');
            }
            if (! Schema::hasColumn('visits', 'completed_at')) {
                $table->dateTime('completed_at')->nullable()->after('sent_to_billing_at');
            }
            if (! Schema::hasColumn('visits', 'left_at')) {
                $table->dateTime('left_at')->nullable()->after('completed_at');
            }
            if (! Schema::hasColumn('visits', 'status_reason')) {
                $table->text('status_reason')->nullable()->after('left_at');
            }
            if (! Schema::hasColumn('visits', 'checked_in_by')) {
                $table->foreignId('checked_in_by')->nullable()->after('status_reason')->constrained('users')->nullOnDelete();
            }

            // Visits now exist from check-in before the doctor writes clinical notes.
            $table->string('chief_complaint', 500)->nullable()->change();
            $table->text('diagnosis')->nullable()->change();
            $table->text('treatment_notes')->nullable()->change();
        });

        Schema::table('appointments', function (Blueprint $table) {
            if (! Schema::hasColumn('appointments', 'is_walk_in')) {
                $table->boolean('is_walk_in')->default(false)->after('status')->index();
            }
        });

        // Idempotent backfill of existing visits (no data loss)
        DB::table('visits')
            ->whereNull('checked_in_at')
            ->orderBy('id')
            ->each(function ($visit) {
                $ts = $visit->visited_at ?? $visit->created_at ?? now()->toDateTimeString();
                DB::table('visits')->where('id', $visit->id)->update([
                    'status' => 'completed',
                    'source' => $visit->appointment_id ? 'appointment' : 'walk_in',
                    'checked_in_at' => $ts,
                    'completed_at' => $ts,
                ]);
            });

        // Idempotent backfill for existing checked_in appointments with no visit
        $checkedInWithoutVisit = DB::table('appointments')
            ->whereNull('appointments.deleted_at')
            ->where('appointments.status', 'checked_in')
            ->whereNotExists(function ($q) {
                $q->select(DB::raw(1))
                    ->from('visits')
                    ->whereColumn('visits.appointment_id', 'appointments.id')
                    ->whereNull('visits.deleted_at');
            })
            ->get();

        foreach ($checkedInWithoutVisit as $appt) {
            $ts = $appt->updated_at ?? $appt->created_at ?? now()->toDateTimeString();
            DB::table('visits')->insert([
                'patient_id' => $appt->patient_id,
                'appointment_id' => $appt->id,
                'dentist_id' => $appt->dentist_id,
                'status' => 'waiting_for_doctor',
                'source' => 'appointment',
                'previous_appointment_status' => 'confirmed',
                'visited_at' => $ts,
                'checked_in_at' => $ts,
                'checked_in_by' => $appt->created_by,
                'chief_complaint' => $appt->reason,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        }

        // Idempotent backfill for existing in_progress appointments with no visit
        $inProgressWithoutVisit = DB::table('appointments')
            ->whereNull('appointments.deleted_at')
            ->where('appointments.status', 'in_progress')
            ->whereNotExists(function ($q) {
                $q->select(DB::raw(1))
                    ->from('visits')
                    ->whereColumn('visits.appointment_id', 'appointments.id')
                    ->whereNull('visits.deleted_at');
            })
            ->get();

        foreach ($inProgressWithoutVisit as $appt) {
            $ts = $appt->updated_at ?? $appt->created_at ?? now()->toDateTimeString();
            DB::table('visits')->insert([
                'patient_id' => $appt->patient_id,
                'appointment_id' => $appt->id,
                'dentist_id' => $appt->dentist_id,
                'status' => 'with_doctor',
                'source' => 'appointment',
                'previous_appointment_status' => 'confirmed',
                'visited_at' => $ts,
                'checked_in_at' => $ts,
                'started_at' => $ts,
                'checked_in_by' => $appt->created_by,
                'chief_complaint' => $appt->reason,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        }
    }

    public function down(): void
    {
        Schema::table('appointments', function (Blueprint $table) {
            if (Schema::hasColumn('appointments', 'is_walk_in')) {
                $table->dropColumn('is_walk_in');
            }
        });

        Schema::table('visits', function (Blueprint $table) {
            if (Schema::hasColumn('visits', 'checked_in_by')) {
                $table->dropConstrainedForeignId('checked_in_by');
            }
            $cols = array_filter([
                'status',
                'source',
                'previous_appointment_status',
                'checked_in_at',
                'started_at',
                'sent_to_billing_at',
                'completed_at',
                'left_at',
                'status_reason',
            ], fn ($c) => Schema::hasColumn('visits', $c));

            if (! empty($cols)) {
                $table->dropColumn(array_values($cols));
            }
        });
    }
};
