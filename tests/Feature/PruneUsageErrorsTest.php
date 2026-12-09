<?php

namespace Tests\Feature;

use Illuminate\Console\Scheduling\Schedule;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class PruneUsageErrorsTest extends TestCase
{
    use RefreshDatabase;

    public function test_deletes_daily_error_totals_older_than_180_days_and_keeps_weekly_totals(): void
    {
        $this->travelTo('2026-12-09 03:30:00');

        DB::table('usage_errors_daily')->insert([
            ['day' => '2026-06-11', 'version' => '0.1.0', 'kind' => 'store', 'count' => 3], // 181 days old
            ['day' => '2026-06-12', 'version' => '0.1.0', 'kind' => 'store', 'count' => 2], // 180 days old
            ['day' => '2026-12-09', 'version' => '0.5.1', 'kind' => 'other', 'count' => 1],
        ]);
        DB::table('usage_weekly')->insert([
            ['week' => '2025-01-06', 'dimension' => 'version', 'value' => '0.0.1', 'count' => 4],
        ]);

        $this->artisan('usage:prune-errors')->assertSuccessful();

        $this->assertSame(['2026-06-12', '2026-12-09'], DB::table('usage_errors_daily')->orderBy('day')->pluck('day')->map(fn ($d) => substr($d, 0, 10))->all());
        $this->assertSame(1, DB::table('usage_weekly')->count());
    }

    public function test_it_is_scheduled_daily(): void
    {
        $events = collect(app(Schedule::class)->events())
            ->filter(fn ($event) => str_contains($event->command ?? '', 'usage:prune-errors'));

        $this->assertCount(1, $events);
        $this->assertSame('30 3 * * *', $events->first()->expression);
    }
}
