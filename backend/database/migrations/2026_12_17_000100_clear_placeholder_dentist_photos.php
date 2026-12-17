<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('dentist_profiles')) {
            DB::table('dentist_profiles')
                ->whereNotNull('photo_media_id')
                ->update(['photo_media_id' => null]);
        }
    }

    public function down(): void
    {
        // Intentional no-op: placeholder dentist photos should not be restored.
    }
};
