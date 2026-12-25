<?php

namespace App\Http\Resources;

use App\Enums\Role;
use App\Models\Visit;
use App\Support\ClinicTime;
use Illuminate\Http\Request;

class PatientDetailResource extends PatientResource
{
    public function toArray(Request $request): array
    {
        $base = parent::toArray($request);
        $isAccountant = $request->user()?->role === Role::Accountant;

        $upcoming = $this->appointments()
            ->with(['patient', 'dentist', 'visit'])
            ->where('starts_at', '>=', ClinicTime::today()['start_kampala']->toDateTimeString())
            ->whereNotIn('status', ['cancelled', 'no_show'])
            ->orderBy('starts_at')
            ->limit(10)
            ->get();

        $base['upcoming_appointments'] = AppointmentResource::collection($upcoming)->resolve($request);
        if ($request->user()?->role->canViewBilling()) {
            $base['latest_invoice'] = null;
            $base['reported_online_insurance'] = $this->reportedOnlineInsurance();
        }

        $canViewHistory = in_array($request->user()?->role, [Role::Admin, Role::Dentist], true);

        if (! $isAccountant) {
            $base['emergency_contacts'] = EmergencyContactResource::collection(
                $this->whenLoaded('emergencyContacts', fn () => $this->emergencyContacts, collect())
            )->resolve($request);
            if ($canViewHistory) {
                $base['medical_history'] = $this->medicalHistory
                    ? (new MedicalHistoryResource($this->medicalHistory->loadMissing('updatedBy')))->resolve($request)
                    : null;
                $base['dental_history'] = $this->dentalHistory
                    ? (new DentalHistoryResource($this->dentalHistory))->resolve($request)
                    : null;
            }
            $recentVisitsQuery = $this->visits()
                ->with(['patient', 'dentist', 'consultationInvoice', 'consultationClearedBy', 'pendingWaiverRequest.requestedBy'])
                ->orderByDesc('visited_at');
            if ($request->user()?->role === Role::Dentist) {
                $recentVisitsQuery->where('dentist_id', $request->user()->id);
            }
            $recentVisits = $recentVisitsQuery->limit(5)->get();
            $base['recent_visits'] = VisitResource::collection($recentVisits)->resolve($request);
            $base['last_visit_at'] = $recentVisits->first()?->visited_at?->toIso8601String();

            $activeVisitQuery = $this->visits()
                ->with(['patient', 'dentist', 'consultationInvoice', 'consultationClearedBy', 'pendingWaiverRequest.requestedBy'])
                ->whereIn('status', Visit::ACTIVE_STATUSES)
                ->orderByDesc('checked_in_at');
            if ($request->user()?->role === Role::Dentist) {
                $activeVisitQuery->where('dentist_id', $request->user()->id);
            }
            $activeVisit = $activeVisitQuery->first();
            $base['active_visit'] = $activeVisit ? (new VisitResource($activeVisit))->resolve($request) : null;
        }

        return $base;
    }
}
