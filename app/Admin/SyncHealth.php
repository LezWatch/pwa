<?php

namespace App\Admin;

use App\Models\CatalogueSnapshot;
use App\Models\Show;
use App\Models\SyncRun;
use Carbon\CarbonImmutable;
use Cron\CronExpression;
use Illuminate\Support\Collection;
use Throwable;

/**
 * What the sync dashboard's status box, tiles and 7-day strip show.
 *
 * Health comes from the newest run that has an outcome: a succeeded or failed
 * run, or a stalled one. A run still in progress changes nothing until it ends.
 */
final class SyncHealth
{
    public const HEALTHY = 'healthy';

    public const FAILING = 'failing';

    public const STALLED = 'stalled';

    public const NONE = 'none';

    /**
     * @param  Collection<int, SyncRun>  $week  runs with an outcome from the last 7 days, oldest first
     */
    private function __construct(
        public readonly string $state,
        public readonly ?SyncRun $latest,
        public readonly ?SyncRun $lastSuccess,
        public readonly ?SyncRun $lastChange,
        public readonly bool $running,
        public readonly ?CarbonImmutable $nextSync,
        public readonly int $shows,
        public readonly ?CatalogueSnapshot $catalogue,
        public readonly ?CatalogueSnapshot $availability,
        public readonly Collection $week,
    ) {}

    public static function now(): self
    {
        $latest = self::latestWithOutcome();

        $state = match (true) {
            $latest === null => self::NONE,
            $latest->isStalled() => self::STALLED,
            $latest->status === SyncRun::STATUS_FAILED => self::FAILING,
            default => self::HEALTHY,
        };

        $succeeded = fn () => SyncRun::where('status', SyncRun::STATUS_SUCCEEDED)->orderByDesc('started_at')->orderByDesc('id');

        return new self(
            state: $state,
            latest: $latest,
            lastSuccess: $succeeded()->first(),
            lastChange: $succeeded()->where(fn ($q) => $q->where('catalogue_changed', true)->orWhere('availability_changed', true))->first(),
            running: SyncRun::where('status', SyncRun::STATUS_RUNNING)
                ->where('started_at', '>=', now()->subMinutes(SyncRun::STALLED_AFTER_MINUTES))->exists(),
            nextSync: self::nextSync(),
            shows: Show::count(),
            // Never the body: it's the whole catalogue.
            catalogue: self::snapshot(CatalogueSnapshot::CATALOGUE),
            availability: self::snapshot(CatalogueSnapshot::AVAILABILITY),
            week: self::withOutcome(SyncRun::query())
                ->where('started_at', '>=', now()->subDays(7))
                ->orderBy('started_at')->orderBy('id')
                ->get(),
        );
    }

    /** "5 succeeded, 1 failed, 0 stalled" for the 7-day strip. */
    public function weekSummary(): string
    {
        $count = fn (string $status) => $this->week->filter(fn (SyncRun $run) => $run->displayStatus() === $status)->count();

        return sprintf('%d succeeded, %d failed, %d stalled', $count(SyncRun::STATUS_SUCCEEDED), $count(SyncRun::STATUS_FAILED), $count('stalled'));
    }

    /** The run health comes from: the newest one that has finished or stalled. */
    public static function latestWithOutcome(): ?SyncRun
    {
        return self::withOutcome(SyncRun::query())->orderByDesc('started_at')->orderByDesc('id')->first();
    }

    /** Finished runs and stalled ones: everything but a run still going. */
    private static function withOutcome($query)
    {
        return $query->where(fn ($q) => $q
            ->where('status', '!=', SyncRun::STATUS_RUNNING)
            ->orWhere('started_at', '<', now()->subMinutes(SyncRun::STALLED_AFTER_MINUTES)));
    }

    private static function snapshot(string $kind): ?CatalogueSnapshot
    {
        return CatalogueSnapshot::query()->select(['kind', 'data_version', 'synced_at'])->find($kind);
    }

    private static function nextSync(): ?CarbonImmutable
    {
        try {
            $next = (new CronExpression((string) config('lwtv.schedule')))->getNextRunDate(now()->utc());
        } catch (Throwable) {
            return null;
        }

        return CarbonImmutable::instance($next)->utc();
    }
}
