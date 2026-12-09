<?php

namespace App\Console\Commands;

use Carbon\CarbonImmutable;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

class PruneUsageErrors extends Command
{
    protected $signature = 'usage:prune-errors';

    protected $description = 'Delete daily error totals older than the keep window (180 days by default). Weekly usage totals are kept.';

    public function handle(): int
    {
        $days = (int) config('usage.keep_error_days');
        $cutoff = CarbonImmutable::now('UTC')->subDays($days)->toDateString();

        $deleted = DB::table('usage_errors_daily')->where('day', '<', $cutoff)->delete();

        $this->info("Pruned {$deleted} daily error rows from before {$cutoff}.");

        return self::SUCCESS;
    }
}
