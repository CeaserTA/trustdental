<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('site_media', function (Blueprint $table) {
            $table->id();
            $table->string('original_name');
            $table->string('stored_path')->unique();
            $table->string('mime_type', 60);
            $table->unsignedInteger('size');
            $table->unsignedInteger('width');
            $table->unsignedInteger('height');
            $table->string('alt_text', 200);
            $table->foreignId('uploaded_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
        });
        Schema::create('website_settings', function (Blueprint $table) {
            $table->id();
            $table->string('key')->unique();
            $table->json('value');
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
        });
        Schema::create('faqs', function (Blueprint $table) {
            $table->id();
            $table->string('question', 200);
            $table->text('answer');
            $table->unsignedInteger('display_order');
            $table->boolean('is_visible')->default(true);
            $table->timestamps();
        });
        Schema::create('dentist_profiles', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->unique()->constrained('users')->cascadeOnDelete();
            $table->string('specialty', 200)->default('');
            $table->text('public_bio')->nullable();
            $table->foreignId('photo_media_id')->nullable()->constrained('site_media')->nullOnDelete();
            $table->boolean('show_on_website')->default(true);
            $table->unsignedInteger('display_order')->default(0);
            $table->timestamps();
        });
        Schema::table('services', function (Blueprint $table) {
            $table->string('public_name', 200)->nullable();
            $table->text('public_description')->nullable();
            $table->string('icon', 24)->default('check');
            $table->boolean('show_on_website')->default(true);
            $table->unsignedInteger('website_order')->default(0);
        });
        Schema::table('insurance_providers', function (Blueprint $table) {
            $table->boolean('show_on_website')->default(true);
            $table->foreignId('logo_media_id')->nullable()->constrained('site_media')->nullOnDelete();
            $table->unsignedInteger('website_order')->default(0);
        });
        Schema::create('booking_requests', function (Blueprint $table) {
            $table->id();
            $table->string('reference', 20)->unique();
            $table->string('full_name', 120)->nullable();
            $table->string('phone', 16)->nullable();
            $table->string('email', 254)->nullable();
            $table->foreignId('service_id')->constrained();
            $table->foreignId('preferred_dentist_id')->nullable()->constrained('users')->nullOnDelete();
            $table->dateTime('preferred_starts_at')->index();
            $table->enum('is_returning_patient', ['yes', 'no', 'unsure'])->nullable();
            $table->foreignId('insurance_provider_id')->nullable()->constrained()->nullOnDelete();
            $table->string('insurance_other', 100)->nullable();
            $table->string('reason', 300)->nullable();
            $table->dateTime('consent_given_at');
            $table->unsignedInteger('consent_text_version');
            $table->string('status', 24)->default('new');
            $table->dateTime('proposed_starts_at')->nullable();
            $table->foreignId('proposed_dentist_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('staff_note', 500)->nullable();
            $table->string('decline_reason', 100)->nullable();
            $table->foreignId('handled_by')->nullable()->constrained('users')->nullOnDelete();
            $table->dateTime('handled_at')->nullable();
            $table->foreignId('appointment_id')->nullable()->unique()->constrained()->nullOnDelete();
            $table->foreignId('patient_id')->nullable()->constrained()->nullOnDelete();
            $table->string('ip_hash', 64)->nullable();
            $table->string('user_agent', 255)->nullable();
            $table->timestamps();
            $table->index(['status', 'created_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('booking_requests');
        Schema::table('insurance_providers', function (Blueprint $table) {
            $table->dropConstrainedForeignId('logo_media_id');
            $table->dropColumn(['show_on_website', 'website_order']);
        });
        Schema::table('services', fn (Blueprint $table) => $table->dropColumn([
            'public_name', 'public_description', 'icon', 'show_on_website', 'website_order',
        ]));
        Schema::dropIfExists('dentist_profiles');
        Schema::dropIfExists('faqs');
        Schema::dropIfExists('website_settings');
        Schema::dropIfExists('site_media');
    }
};
