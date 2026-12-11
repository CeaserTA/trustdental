<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class BookingRequest extends Model
{
    use HasFactory;

    public const STATUSES = ['new', 'confirmed', 'alternative_proposed', 'declined', 'spam', 'expired'];
    public const ACTIONABLE = ['new', 'alternative_proposed'];

    protected $guarded = ['id'];

    protected function casts(): array
    {
        return [
            'preferred_starts_at' => 'immutable_datetime', 'proposed_starts_at' => 'immutable_datetime',
            'consent_given_at' => 'immutable_datetime', 'handled_at' => 'immutable_datetime',
            'consent_text_version' => 'integer',
        ];
    }

    public function service(): BelongsTo { return $this->belongsTo(Service::class); }
    public function preferredDentist(): BelongsTo { return $this->belongsTo(User::class, 'preferred_dentist_id'); }
    public function insurer(): BelongsTo { return $this->belongsTo(InsuranceProvider::class, 'insurance_provider_id'); }
    public function patient(): BelongsTo { return $this->belongsTo(Patient::class); }
    public function appointment(): BelongsTo { return $this->belongsTo(Appointment::class); }
}
