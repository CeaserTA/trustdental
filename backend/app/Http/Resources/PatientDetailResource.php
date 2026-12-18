<?php

namespace App\Http\Resources;

use App\Enums\Role;
use App\Support\ClinicTime;
use Illuminate\Http\Request;

class PatientDetailResource extends PatientResource
{
    public function toArray(Request $request): array
    {
        $base = parent::toArray($request);
        $isAccountant = $request->user()?->role === Role::Accountant;

        $upcoming = $this->appointments()
            ->with(['patient', 'dentist'])
            ->where('starts_at', '>=', ClinicTime::today()['start_kampala']->toDateTimeString())
            ->whereNotIn('status', ['cancelled', 'no_show'])
            ->orderBy('starts_at')
            ->limit(10)
            ->get();

        $base['upcoming_appointments'] = AppointmentResource::collection($upcoming)->resolve($request);
        if ($request->user()?->role->canViewBilling()) {
            $base['latest_invoice'] = null;
        }

        if (! $isAccountant) {
            $base['emergency_contacts'] = EmergencyContactResource::collection(
                $this->whenLoaded('emergencyContacts', fn () => $this->emergencyContacts, collect())
            )->resolve($request);
            $base['medical_history'] = $this->medicalHistory
                ? (new MedicalHistoryResource($this->medicalHistory->loadMissing('updatedBy')))->resolve($request)
                : null;
            $base['dental_history'] = $this->dentalHistory
                ? (new DentalHistoryResource($this->dentalHistory))->resolve($request)
                : null;
            $recentVisits = $this->visits()
                ->with('dentist')
                ->orderByDesc('visited_at')
                ->limit(5)
                ->get();
            $base['recent_visits'] = VisitResource::collection($recentVisits)->resolve($request);
            $base['last_visit_at'] = $recentVisits->first()?->visited_at?->toIso8601String();
        }

        return $base;
    }
}
