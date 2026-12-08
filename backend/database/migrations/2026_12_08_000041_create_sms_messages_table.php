<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('sms_messages', function (Blueprint $table) {
            $table->id();
            $table->foreignId('patient_id')->nullable()->constrained('patients')->nullOnDelete();
            $table->string('phone', 32)->index();
            $table->text('body');
            $table->string('event_type', 40)->index();
            $table->string('status', 24)->default('queued')->index();
            $table->string('provider_message_id', 120)->nullable();
            $table->string('error', 500)->nullable();
            $table->string('dedupe_key', 150)->nullable()->unique();
            $table->dateTime('sent_at')->nullable()->index();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('sms_messages');
    }
};
