<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('payments', function (Blueprint $table) {
            $table->id();
            $table->string('receipt_number', 32)->unique();
            $table->foreignId('invoice_id')->constrained('invoices');
            $table->foreignId('patient_id')->constrained('patients');
            $table->bigInteger('amount'); // Whole UGX; negative for reversals (payments are never deleted)
            $table->string('method', 32)->index();
            $table->string('reference', 120)->nullable();
            $table->dateTime('paid_at')->index();
            $table->foreignId('received_by')->constrained('users');
            $table->text('notes')->nullable();
            $table->foreignId('reversed_payment_id')->nullable()->constrained('payments')->nullOnDelete();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('payments');
    }
};
