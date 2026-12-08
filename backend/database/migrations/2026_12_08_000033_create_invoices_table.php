<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('invoices', function (Blueprint $table) {
            $table->id();
            $table->string('invoice_number', 32)->unique();
            $table->foreignId('patient_id')->constrained('patients');
            $table->foreignId('visit_id')->nullable()->constrained('visits')->nullOnDelete();
            $table->dateTime('issued_at')->index();
            $table->date('due_date')->index();
            $table->unsignedBigInteger('subtotal')->default(0); // Whole UGX
            $table->unsignedBigInteger('discount_amount')->default(0);
            $table->string('discount_reason', 255)->nullable();
            $table->unsignedBigInteger('insurance_amount')->default(0);
            $table->string('insurance_provider_name', 150)->nullable();
            $table->unsignedBigInteger('total')->default(0);
            $table->bigInteger('amount_paid')->default(0);
            $table->bigInteger('balance')->default(0);
            $table->string('status', 32)->default('issued')->index();
            $table->string('void_reason', 500)->nullable();
            $table->foreignId('created_by')->constrained('users');
            $table->timestamps();
            $table->softDeletes();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('invoices');
    }
};
