<?php

namespace App\Events;

use App\Models\WaiverRequest;
use Illuminate\Foundation\Events\Dispatchable;
use Illuminate\Queue\SerializesModels;

/**
 * Emitted from ConsultationGateService when staff request an emergency
 * consultation-fee waiver. Future SMS listeners can subscribe to notify Admins.
 */
class WaiverRequested
{
    use Dispatchable, SerializesModels;

    public function __construct(public readonly WaiverRequest $waiverRequest) {}
}
