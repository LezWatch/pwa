<?php

namespace App\Usage;

use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

/**
 * Adds to the usage totals. Each call is one upsert, so a request is counted whole or
 * not at all, and two racing requests both land. The week and the day come from the
 * server's clock, never the phone's.
 */
final class UsageCounts
{
    /** The Monday (UTC) of the ISO week `$at` falls in, as Y-m-d. */
    public static function weekOf(CarbonImmutable $at): string
    {
        return $at->utc()->startOfWeek(CarbonImmutable::MONDAY)->toDateString();
    }

    /**
     * One weekly ping: +1 to this week's version and installed totals, and +1 to last
     * week's total for each feature flag. Only single totals, never a combination.
     *
     * @param  list<string>  $features
     */
    public function ping(string $version, bool $installed, array $features): void
    {
        $now = CarbonImmutable::now('UTC');
        $week = self::weekOf($now);
        $lastWeek = self::weekOf($now->subWeek());

        $rows = [
            ['week' => $week, 'dimension' => 'version', 'value' => $version, 'count' => 1],
            ['week' => $week, 'dimension' => 'installed', 'value' => $installed ? 'true' : 'false', 'count' => 1],
        ];
        foreach ($features as $feature) {
            $rows[] = ['week' => $lastWeek, 'dimension' => 'feature', 'value' => $feature, 'count' => 1];
        }

        $this->increment('usage_weekly', $rows, ['week', 'dimension', 'value']);
    }

    /**
     * One daily error count: +1 to today's total for this version and each kind.
     *
     * @param  list<string>  $kinds
     */
    public function errors(string $version, array $kinds): void
    {
        $day = CarbonImmutable::now('UTC')->toDateString();

        $rows = array_map(
            fn (string $kind) => ['day' => $day, 'version' => $version, 'kind' => $kind, 'count' => 1],
            $kinds,
        );

        $this->increment('usage_errors_daily', $rows, ['day', 'version', 'kind']);
    }

    /**
     * @param  list<array<string, mixed>>  $rows
     * @param  list<string>  $unique
     */
    private function increment(string $table, array $rows, array $unique): void
    {
        $query = DB::table($table);
        $count = $query->getGrammar()->wrap('count');

        $query->upsert($rows, $unique, ['count' => DB::raw("{$count} + 1")]);
    }
}
