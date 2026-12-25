<?php

namespace App\Http\Resources;

use App\Enums\Role;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class PatientResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        $isAccountant = $request->user()?->role === Role::Accountant;

        $data = [
            'id' => $this->id,
            'patient_number' => $this->patient_number,
            'first_name' => $this->first_name,
            'last_name' => $this->last_name,
            'full_name' => $this->full_name,
            'date_of_birth' => $this->date_of_birth?->format('Y-m-d'),
            'gender' => $this->gender,
            'phone' => $this->phone,
            'alternative_phone' => $this->alternative_phone,
            'email' => $this->email,
            'address' => $this->address,
            'district' => $this->district,
            'occupation' => $this->occupation,
            'national_id' => $this->national_id,
            'notes' => $isAccountant ? null : $this->notes,
            'sms_opt_out' => (bool) $this->sms_opt_out,
            'last_visit_at' => $this->last_visit_at ?? null,
            'registered_by' => $this->registered_by,
            'registration_source' => $this->registration_source ?? 'walk_in',
            'insurance_summary' => $this->insuranceSummary(),
            'created_at' => $this->created_at?->toIso8601String(),
        ];

        if ($request->user()?->role->canViewBilling()) {
            $data['outstanding_balance'] = (int) $this->invoices()
                ->where('status', '!=', 'void')
                ->where('balance', '>', 0)
                ->sum('balance');
        }

        $canViewHistory = in_array($request->user()?->role, [Role::Admin, Role::Dentist], true);
        if ($canViewHistory) {
            $data['allergies'] = $this->relationLoaded('medicalHistory')
                ? $this->medicalHistory?->allergies
                : null;
            $data['chronic_conditions'] = $this->relationLoaded('medicalHistory')
                ? $this->medicalHistory?->chronic_conditions
                : null;
        }

        return $data;
    }
}
