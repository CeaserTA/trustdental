<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;

class SequenceService
{
    /**
     * Generate a concurrency-safe sequential number (e.g. TD-000101, INV-000001, RCP-000001).
     */
    public function next(string $name, string $prefix, int $pad = 6, int $startAt = 1): string
    {
        $nextVal = DB::transaction(function () use ($name, $startAt) {
            $row = DB::table('sequences')
                ->where('name', $name)
                ->lockForUpdate()
                ->first();

            if (! $row) {
                DB::table('sequences')->insert([
                    'name' => $name,
                    'last_value' => $startAt,
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);

                return $startAt;
            }

            $next = max((int) $row->last_value + 1, $startAt);
            DB::table('sequences')
                ->where('name', $name)
                ->update([
                    'last_value' => $next,
                    'updated_at' => now(),
                ]);

            return $next;
        });

        return $prefix . str_pad((string) $nextVal, $pad, '0', STR_PAD_LEFT);
    }
}
