<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class Setting extends Model
{
    public const DEFAULT_INSURANCE_DECLARATION_TEXT = 'I confirm that the personal and insurance details on this form are correct and that I received the services and medicines listed. I authorise Trust Dental to share this form and the treatment and billing information needed to process my claim with my insurer. I understand that I am responsible for any co-payment and for services or medicines my insurance does not cover.';

    protected $fillable = ['key', 'value'];

    public static function getAllAsClinicArray(): array
    {
        $rows = self::query()->pluck('value', 'key')->all();

        $configuredServiceId = isset($rows['consultation_service_id']) && $rows['consultation_service_id'] !== ''
            ? (int) $rows['consultation_service_id']
            : null;

        $consultationService = $configuredServiceId
            ? Service::query()->find($configuredServiceId)
            : Service::query()->where('code', 'CONS-01')->first();

        return [
            'clinic_name' => $rows['clinic_name'] ?? 'Trust Dental',
            'branch_name' => $rows['branch_name'] ?? 'Mbarara, Uganda',
            'address' => $rows['address'] ?? 'Mbarara, Uganda',
            'phone' => $rows['phone'] ?? '+256 772 200 100',
            'currency' => $rows['currency'] ?? 'UGX',
            'working_hours' => $rows['working_hours'] ?? 'Mon–Sat · 08:00–17:00',
            'default_appointment_minutes' => (int) ($rows['default_appointment_minutes'] ?? 30),
            'discount_approval_limit' => (int) ($rows['discount_approval_limit'] ?? 50000),
            'invoice_due_days' => max(0, min(90, (int) ($rows['invoice_due_days'] ?? 14))),
            'recall_months' => max(1, (int) ($rows['recall_months'] ?? 6)),
            'invoice_footer' => $rows['invoice_footer'] ?? 'Thank you for trusting Trust Dental Clinic. Payment due within 14 days.',
            'allow_receptionist_override' => filter_var($rows['allow_receptionist_override'] ?? '0', FILTER_VALIDATE_BOOLEAN),
            'booking_past_grace_minutes' => max(0, min(60, (int) ($rows['booking_past_grace_minutes'] ?? 15))),
            'walk_in_cutoff_minutes' => max(0, min(60, (int) ($rows['walk_in_cutoff_minutes'] ?? 0))),
            'lunch_break_enabled' => filter_var($rows['lunch_break_enabled'] ?? '1', FILTER_VALIDATE_BOOLEAN),
            'lunch_break_start' => $rows['lunch_break_start'] ?? '13:00',
            'lunch_break_end' => $rows['lunch_break_end'] ?? '14:00',
            'consultation_fee_required' => filter_var($rows['consultation_fee_required'] ?? '1', FILTER_VALIDATE_BOOLEAN),
            'consultation_service_id' => $consultationService?->id,
            'consultation_fee_amount' => $consultationService ? (int) $consultationService->default_price : 0,
            'consultation_service_name' => $consultationService?->name,
            'consultation_service_code' => $consultationService?->code,
            'patient_adult_age' => max(16, min(21, (int) ($rows['patient_adult_age'] ?? 18))),
            'insurance_declaration_text' => (isset($rows['insurance_declaration_text']) && trim((string) $rows['insurance_declaration_text']) !== '')
                ? (string) $rows['insurance_declaration_text']
                : self::DEFAULT_INSURANCE_DECLARATION_TEXT,
            'insurance_declaration_version' => max(1, (int) ($rows['insurance_declaration_version'] ?? 1)),
        ];
    }
}
