<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('medical_histories', function (Blueprint $table) {
            $table->id();
            $table->foreignId('patient_id')->unique()->constrained('patients')->cascadeOnDelete();
            $table->text('allergies')->nullable();
            $table->text('current_medications')->nullable();
            $table->text('chronic_conditions')->nullable();
            $table->text('previous_surgeries')->nullable();
            $table->boolean('is_pregnant')->default(false);
            $table->boolean('smoker')->default(false);
            $table->text('other_notes')->nullable();
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('medical_histories');
    }
};
