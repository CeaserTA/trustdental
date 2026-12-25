<?php

namespace App\Models;

use App\Traits\Auditable;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Database\Eloquent\SoftDeletes;

class Patient extends Model
{
    use HasFactory, SoftDeletes, Auditable;

    public const REGISTRATION_SOURCES = [
        'walk_in',
        'website',
        'other',
    ];

    protected $fillable = [
        'patient_number',
        'first_name',
        'last_name',
        'date_of_birth',
        'gender',
        'phone',
        'alternative_phone',
        'email',
        'address',
        'district',
        'occupation',
        'national_id',
        'notes',
        'sms_opt_out',
        'registered_by',
        'registration_source',
    ];

    protected function casts(): array
    {
        return [
            'date_of_birth' => 'date:Y-m-d',
            'sms_opt_out' => 'boolean',
            'national_id' => 'encrypted',
        ];
    }

    public function getFullNameAttribute(): string
    {
        return trim($this->last_name . ' ' . $this->first_name);
    }

    public function registeredBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'registered_by');
    }

    public function emergencyContacts(): HasMany
    {
        return $this->hasMany(EmergencyContact::class);
    }

    public function medicalHistory(): HasOne
    {
        return $this->hasOne(MedicalHistory::class);
    }

    public function dentalHistory(): HasOne
    {
        return $this->hasOne(DentalHistory::class);
    }

    public function appointments(): HasMany
    {
        return $this->hasMany(Appointment::class);
    }

    public function visits(): HasMany
    {
        return $this->hasMany(Visit::class);
    }

    public function treatmentPlans(): HasMany
    {
        return $this->hasMany(TreatmentPlan::class);
    }

    public function files(): HasMany
    {
        return $this->hasMany(PatientFile::class);
    }

    public function invoices(): HasMany
    {
        return $this->hasMany(Invoice::class);
    }

    public function insurances(): HasMany
    {
        return $this->hasMany(PatientInsurance::class);
    }

    public function bookingRequests(): HasMany
    {
        return $this->hasMany(BookingRequest::class);
    }

    /**
     * Minimal read-only summary safe for all roles (including Dentist — no member numbers or billing amounts).
     * Excludes inactive policies and inactive providers.
     *
     * @return array{provider_name: string, verified: bool}|null
     */
    public function insuranceSummary(): ?array
    {
        $policies = $this->relationLoaded('insurances')
            ? $this->insurances
            : $this->insurances()->with('provider')->get();

        $activeWithActiveProvider = $policies->filter(
            fn (PatientInsurance $pi) => $pi->is_active && $pi->provider && $pi->provider->is_active
        );

        if ($activeWithActiveProvider->isEmpty()) {
            return null;
        }

        // Prefer an eligible (verified & valid) policy; otherwise the most recently updated active one.
        $eligible = $activeWithActiveProvider->first(fn (PatientInsurance $pi) => $pi->isEligible());
        $best = $eligible ?? $activeWithActiveProvider->sortByDesc('id')->first();

        return [
            'provider_name' => $best->provider->name,
            'verified' => $best->isEligible(),
        ];
    }

    /**
     * Latest website booking request's reported insurer hint, if not yet linked as an active policy.
     *
     * @return array{booking_reference: string, provider_id: int, provider_name: string}|null
     */
    public function reportedOnlineInsurance(): ?array
    {
        $booking = $this->bookingRequests()
            ->with('insurer')
            ->whereNotNull('insurance_provider_id')
            ->latest('id')
            ->first();

        if (! $booking || ! $booking->insurer || ! $booking->insurer->is_active) {
            return null;
        }

        $policies = $this->relationLoaded('insurances')
            ? $this->insurances
            : $this->insurances()->get();

        $alreadyHasActive = $policies->contains(
            fn (PatientInsurance $pi) => $pi->is_active && (int) $pi->insurance_provider_id === (int) $booking->insurance_provider_id
        );

        if ($alreadyHasActive) {
            return null;
        }

        return [
            'booking_reference' => $booking->reference,
            'provider_id' => (int) $booking->insurance_provider_id,
            'provider_name' => $booking->insurer->name,
        ];
    }
}
