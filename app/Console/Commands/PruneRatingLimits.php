<?php

namespace App\Console\Commands;

use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

class PruneRatingLimits extends Command
{
    protected $signature = 'ratings:prune-limits';

    protected $description = 'Delete expired rate-limit counters (the cache store only drops an entry when it is read again).';

    public function handle(): int
    {
        $deleted = DB::table('ratings_limits')->where('expiration', '<=', now()->timestamp)->delete();

        $this->info("Pruned {$deleted} expired rate-limit rows.");

        return self::SUCCESS;
    }
}
