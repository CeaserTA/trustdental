<?php

namespace App\Console\Commands;

use App\Models\AuditLog;
use App\Models\BookingRequest;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

class BookingRetentionCommand extends Command
{
    protected $signature = 'clinic:booking-retention';
    protected $description = 'Expire unattended public requests and delete requests past the retention period';

    public function handle(): int
    {
        BookingRequest::where('status', 'new')
            ->where('created_at', '<=', now()->subDays(max(1, config('website.expiration_days'))))
            ->chunkById(100, function ($rows) {
                foreach ($rows as $row) {
                    DB::transaction(function () use ($row) {
                        $booking = BookingRequest::whereKey($row->id)->where('status', 'new')->lockForUpdate()->first();
                        if ($booking) {
                            $booking->update(['status' => 'expired', 'handled_at' => now()]);
                            AuditLog::record('updated', 'BookingRequest', $row->id, ['status' => 'new'], ['status' => 'expired']);
                        }
                    }, 3);
                }
            });

        BookingRequest::whereIn('status', ['declined', 'spam', 'expired'])
            ->whereRaw('COALESCE(handled_at, created_at) <= ?', [now()->subDays(max(1, config('website.retention_days')))])
            ->chunkById(100, function ($rows) {
                foreach ($rows as $row) {
                    DB::transaction(function () use ($row) {
                        $row->delete();
                        AuditLog::record('deleted', 'BookingRequest', $row->id, ['status' => $row->status]);
                    });
                }
            });
        return self::SUCCESS;
    }
}
