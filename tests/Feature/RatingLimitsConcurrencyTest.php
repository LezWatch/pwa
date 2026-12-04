<?php

namespace Tests\Feature;

use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use PDO;
use Tests\TestCase;

/**
 * The rate limiter against a real WAL file with a second writer. Laravel's
 * DatabaseStore increments in a DEFERRED transaction: a SELECT, then an
 * UPDATE. If another connection commits between the two, SQLite refuses the
 * upgrade with SQLITE_BUSY at once (the snapshot is stale, so busy_timeout
 * can't help). Limits::hit retries the whole hit in a fresh transaction.
 */
class RatingLimitsConcurrencyTest extends TestCase
{
    private string $file;

    protected function setUp(): void
    {
        parent::setUp();

        $this->file = sys_get_temp_dir().'/lwtv-limits-'.bin2hex(random_bytes(4)).'.sqlite';
        touch($this->file);
        config(['database.connections.sqlite.database' => $this->file]);
        DB::purge('sqlite');
        Artisan::call('migrate', ['--force' => true]);

        Carbon::setTestNow(Carbon::createFromTimestamp(1_800_000_000));
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        DB::disconnect('sqlite');
        foreach (['', '-wal', '-shm'] as $suffix) {
            @unlink($this->file.$suffix);
        }

        parent::tearDown();
    }

    public function test_a_limit_hit_survives_a_write_committed_between_its_read_and_its_write(): void
    {
        $this->assertSame('wal', strtolower((string) DB::selectOne('PRAGMA journal_mode')->journal_mode));

        // Another process commits right after the limiter's SELECT inside its transaction,
        // so before its UPDATE upgrades the read to a write.
        $other = new PDO("sqlite:{$this->file}");
        $other->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
        $fired = false;
        DB::listen(function ($query) use ($other, &$fired) {
            if (! $fired && DB::transactionLevel() > 0 && str_starts_with($query->sql, 'select * from "ratings_limits"')) {
                $fired = true;
                $other->exec("INSERT INTO ratings_limits (key, value, expiration) VALUES ('other', 'i:1;', 1)");
            }
        });

        // The delete route's first act is the per-IP limit; an unsigned body then fails validation.
        $response = $this->json('DELETE', '/api/ratings', ['publicKey' => 'x']);

        $this->assertTrue($fired);
        $this->assertNotSame(500, $response->status());
        $response->assertStatus(422);
    }

    public function test_the_retry_is_bounded_and_then_the_busy_error_surfaces(): void
    {
        // A writer that commits after every one of the limiter's reads: no attempt can succeed.
        $other = new PDO("sqlite:{$this->file}");
        $other->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
        $reads = 0;
        DB::listen(function ($query) use ($other, &$reads) {
            if (DB::transactionLevel() > 0 && str_starts_with($query->sql, 'select * from "ratings_limits"')) {
                $reads++;
                $other->exec("INSERT OR REPLACE INTO ratings_limits (key, value, expiration) VALUES ('other', 'i:{$reads};', 1)");
            }
        });

        $response = $this->json('DELETE', '/api/ratings', ['publicKey' => 'x']);

        $this->assertSame(3, $reads);
        $response->assertStatus(500);
        $this->assertSame(5, $response->exception?->errorInfo[1] ?? null);
    }
}
