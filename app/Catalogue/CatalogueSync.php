<?php

namespace App\Catalogue;

use App\Models\CatalogueSnapshot;
use App\Models\Show;
use App\Models\SyncRun;
use Illuminate\Contracts\Cache\Lock;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * The one place a catalogue sync happens, whoever starts it.
 */
class CatalogueSync
{
    /**
     * The database store, because the app and scheduler containers share
     * only the SQLite volume; a file-cache lock wouldn't be seen by both.
     */
    public const LOCK_STORE = 'database';

    public const LOCK_NAME = 'lwtv:sync';

    /** Long enough for any real sync, short enough that a crash doesn't block for long. */
    public const LOCK_SECONDS = 900;

    /**
     * Decoding the 2.4 MB availability file alone takes about 60 MB, and a
     * live sync peaks near 128 MB, php.ini-production's default. Raised for
     * the sync only, and never lowered.
     */
    public const MEMORY_LIMIT = '512M';

    /** How many contract violations go into a failed run's error; the log gets them all. */
    public const VIOLATIONS_SHOWN = 10;

    public function __construct(private CatalogueSource $source) {}

    /**
     * @param  'schedule'|'cli'|'admin'  $trigger
     * @param  bool  $force  accept a catalogue that shrank by more than lwtv.max_shrink
     *
     * @throws SyncAlreadyRunning when another sync holds the lock (no run is recorded)
     */
    public function run(string $trigger, bool $force = false): SyncRun
    {
        self::raiseMemoryLimit();

        $lock = Cache::store(self::LOCK_STORE)->lock(self::LOCK_NAME, self::LOCK_SECONDS);

        try {
            $acquired = $lock->get();
        } catch (QueryException $e) {
            if (! self::isBusy($e)) {
                throw $e;
            }

            // SQLite stayed busy past its timeout: something else is writing,
            // most likely another sync's transaction. Same answer: not now.
            throw new SyncAlreadyRunning($e);
        }

        if (! $acquired) {
            throw new SyncAlreadyRunning;
        }

        try {
            $run = SyncRun::create([
                'trigger' => $trigger,
                'status' => SyncRun::STATUS_RUNNING,
                'started_at' => now(),
            ]);

            try {
                return $this->sync($run, $force);
            } catch (Throwable $e) {
                $run->update([
                    'status' => SyncRun::STATUS_FAILED,
                    'finished_at' => now(),
                    'error' => $e->getMessage(),
                ]);

                throw $e;
            }
        } finally {
            $this->release($lock);
        }
    }

    /**
     * The sync's own result matters more than the unlock. If the database is
     * too busy to release, the lock expires on its own after LOCK_SECONDS.
     */
    private function release(Lock $lock): void
    {
        try {
            $lock->release();
        } catch (QueryException $e) {
            Log::warning('Catalogue sync lock not released; it will expire on its own', [
                'reason' => $e->getMessage(),
                'expires_in_seconds' => self::LOCK_SECONDS,
            ]);
        }
    }

    private static function raiseMemoryLimit(): void
    {
        $current = ini_parse_quantity((string) ini_get('memory_limit'));
        if ($current !== -1 && $current < ini_parse_quantity(self::MEMORY_LIMIT)) {
            ini_set('memory_limit', self::MEMORY_LIMIT);
        }
    }

    /** SQLITE_BUSY (5) or SQLITE_LOCKED (6), as PDO reports them. */
    private static function isBusy(QueryException $e): bool
    {
        return in_array($e->errorInfo[1] ?? null, [5, 6], true)
            || str_contains($e->getMessage(), 'database is locked')
            || str_contains($e->getMessage(), 'database table is locked');
    }

    private function sync(SyncRun $run, bool $force): SyncRun
    {
        try {
            self::guardSchema();
            $result = $this->syncCatalogue($force);
            $run->fill([
                'catalogue_version' => $result['version'],
                'catalogue_changed' => $result['changed'],
                'total' => $result['total'],
                'added' => $result['added'],
                'updated' => $result['updated'],
                'removed' => $result['removed'],
            ]);

            $availability = $this->syncAvailability($force);
            $run->fill([
                'availability_version' => $availability['version'],
                'availability_changed' => $availability['changed'],
                'availability_dropped' => $availability['dropped'],
            ]);
        } catch (CatalogueUnavailable|SyncRefused $e) {
            // Scheduled output is discarded, so keep logging alongside the run record.
            Log::error('Catalogue sync failed', ['reason' => $e->getMessage()]);

            $run->update([
                'status' => SyncRun::STATUS_FAILED,
                'finished_at' => now(),
                'error' => $e->getMessage(),
            ]);

            return $run;
        }

        $run->update([
            'status' => SyncRun::STATUS_SUCCEEDED,
            'finished_at' => now(),
        ]);

        return $run;
    }

    /**
     * @return array{version: string, changed: bool, total: int, added: int, updated: int, removed: int}
     *
     * @throws CatalogueUnavailable|SyncRefused and nothing is written
     */
    private function syncCatalogue(bool $force): array
    {
        // Fetch first. If this fails, nothing below runs and the cache is untouched.
        $catalogue = $this->source->catalogue();
        $version = $catalogue['data_version'] ?? null;

        $stored = CatalogueSnapshot::of(CatalogueSnapshot::CATALOGUE);
        if ($stored !== null && $stored->data_version === $version) {
            return ['version' => $version, 'changed' => false, 'total' => Show::count(), 'added' => 0, 'updated' => 0, 'removed' => 0];
        }

        $this->check('catalogue', AppCatalogueContract::catalogueViolations($catalogue));

        $catalogue = self::fillPendingFields($catalogue);
        $records = $catalogue['shows'];
        if (! $force) {
            $this->guardShrink(count($records), Show::count());
        }
        $incomingIds = array_column($records, 'id');

        [$added, $updated, $removed] = DB::transaction(function () use ($catalogue, $records, $incomingIds) {
            $existingIds = Show::query()->pluck('id')->all();
            $now = now();

            $rows = array_map(fn (array $show) => ShowRows::fromContract($show, $now), $records);

            // Chunked to stay under SQLite's bound-parameter limit.
            foreach (array_chunk($rows, 200) as $chunk) {
                Show::upsert($chunk, ['id'], ShowRows::UPDATE);
            }

            $goneIds = array_values(array_diff($existingIds, $incomingIds));
            foreach (array_chunk($goneIds, 500) as $chunk) {
                Show::whereIn('id', $chunk)->delete();
            }

            $this->store(CatalogueSnapshot::CATALOGUE, $catalogue);

            $updated = count(array_intersect($incomingIds, $existingIds));

            return [count($records) - $updated, $updated, count($goneIds)];
        });

        return ['version' => $version, 'changed' => true, 'total' => count($records), 'added' => $added, 'updated' => $updated, 'removed' => $removed];
    }

    /**
     * Checked against the catalogue now stored, which may be newer than the
     * one this availability file was built from.
     *
     * @return array{version: string, changed: bool, dropped: int}
     *
     * @throws CatalogueUnavailable|SyncRefused and availability is not written
     */
    private function syncAvailability(bool $force): array
    {
        // Only the version: the body isn't needed, and it's large.
        $catalogueVersion = CatalogueSnapshot::query()->whereKey(CatalogueSnapshot::CATALOGUE)->value('data_version');

        $availability = $this->source->availability();
        $version = $availability['data_version'] ?? null;

        $stored = CatalogueSnapshot::of(CatalogueSnapshot::AVAILABILITY);
        if ($stored !== null
            && $stored->data_version === $version
            && $stored->catalogue_version === $catalogueVersion) {
            return ['version' => $version, 'changed' => false, 'dropped' => 0];
        }

        // Shape first, so a mangled file can't be "cleaned" into a valid one.
        $this->check('availability', AppCatalogueContract::availabilityViolations($availability));

        // The two routes refresh on their own schedules, so availability can
        // still list a show WordPress just unpublished. Drop those, but only a
        // few: a file whose ids mostly don't match was built wrong.
        $ids = Show::query()->pluck('id')->all();
        $known = array_flip(array_map('strval', $ids));
        $listed = count($availability['shows']);
        $availability['shows'] = array_filter($availability['shows'], fn ($id) => isset($known[(string) $id]), ARRAY_FILTER_USE_KEY);
        $dropped = $listed - count($availability['shows']);

        if (! $force) {
            if ($dropped > $listed * (float) config('lwtv.max_shrink')) {
                throw new SyncRefused("availability lists {$dropped} shows the catalogue lacks, of {$listed}; run lwtv:sync --force to accept it");
            }
            if ($availability['shows'] === [] && $ids !== []) {
                throw new SyncRefused('availability has no shows; run lwtv:sync --force to accept it');
            }
        }

        $catalogueIds = ['shows' => array_map(fn ($id) => ['id' => $id], $ids)];
        $this->check('availability', AppCatalogueContract::availabilityViolations($availability, $catalogueIds));

        if ($dropped > 0) {
            Log::info('Availability listed shows not in the catalogue; dropped them', ['dropped' => $dropped]);
        }

        $this->store(CatalogueSnapshot::AVAILABILITY, $availability, $catalogueVersion);

        return ['version' => $version, 'changed' => true, 'dropped' => $dropped];
    }

    /**
     * Gives every show the fields WordPress doesn't send yet, with the value a
     * missing one stands for, so the snapshot phones get always has them. A
     * value WordPress did send is kept. Only the snapshot carries `added`: the
     * shows table has no column for it, since nothing on the server reads it.
     *
     * @param  array<string, mixed>  $catalogue  a catalogue that passed the contract
     * @return array<string, mixed>
     */
    private static function fillPendingFields(array $catalogue): array
    {
        foreach ($catalogue['shows'] as $i => $show) {
            $catalogue['shows'][$i] = $show + AppCatalogueContract::PENDING_SHOW_FIELDS;
        }

        return $catalogue;
    }

    /**
     * A response can pass the contract and still be a half-built export. Refuse
     * an empty catalogue, or one that loses more than lwtv.max_shrink of the
     * shows held now. An empty table (the first sync) is never blocked.
     *
     * @throws SyncRefused
     */
    /**
     * Code newer than the schema fails deep in a query with "no such table".
     * Only the app container migrates, and only when it starts. Locally,
     * compose.override.yaml mounts the checkout, so a pull changes the code
     * under running containers without migrating.
     *
     * @throws SyncRefused when migrations are pending, before anything is fetched
     */
    private static function guardSchema(): void
    {
        $migrator = app('migrator');
        $files = $migrator->getMigrationFiles([database_path('migrations'), ...$migrator->paths()]);
        $pending = array_values(array_diff(array_keys($files), $migrator->getRepository()->getRan()));

        if ($pending === []) {
            return;
        }

        $count = count($pending);
        throw new SyncRefused(sprintf(
            'The database is behind the code: %d %s not run (%s). Run `php artisan migrate --force` in the app container, or restart it.',
            $count,
            $count === 1 ? 'migration has' : 'migrations have',
            implode(', ', $pending),
        ));
    }

    private function guardShrink(int $incoming, int $existing): void
    {
        if ($existing === 0) {
            return;
        }

        $lost = $existing - $incoming;
        if ($incoming === 0 || $lost > $existing * (float) config('lwtv.max_shrink')) {
            throw new SyncRefused("catalogue has {$incoming} shows, down from {$existing}; run lwtv:sync --force to accept it");
        }
    }

    /**
     * @param  list<string>  $violations
     *
     * @throws SyncRefused when there are any
     */
    private function check(string $kind, array $violations): void
    {
        if ($violations === []) {
            return;
        }

        Log::error("The {$kind} response failed the contract", ['violations' => $violations]);

        throw new SyncRefused(sprintf(
            '%s failed the contract: %s (%d in all)',
            $kind,
            implode('; ', array_slice($violations, 0, self::VIOLATIONS_SHOWN)),
            count($violations),
        ));
    }

    /** @param array<string, mixed> $data a response that passed the contract */
    private function store(string $kind, array $data, ?string $catalogueVersion = null): void
    {
        CatalogueSnapshot::updateOrCreate(['kind' => $kind], [
            'data_version' => $data['data_version'],
            'generated_at' => $data['generated_at'],
            'body' => SnapshotBody::encode($kind, $data),
            'catalogue_version' => $catalogueVersion,
            'synced_at' => now(),
        ]);
    }
}
