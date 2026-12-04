<?php

namespace Tests\Feature;

use App\Models\Rating;
use App\Models\RatingKey;
use App\Ratings\Base64Url;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use PDO;
use Tests\TestCase;

/**
 * The delete against a real WAL file with a second writer, which the shared
 * in-memory database of the other ratings tests can't show. In a DEFERRED
 * transaction a read opens a snapshot; if another connection commits before
 * the first write, SQLite refuses the upgrade at once (SQLITE_BUSY_SNAPSHOT,
 * which busy_timeout doesn't wait out). So the delete's first statement must
 * be a write.
 */
class RatingsDeleteConcurrencyTest extends TestCase
{
    private string $file;

    protected function setUp(): void
    {
        parent::setUp();

        $this->file = sys_get_temp_dir().'/lwtv-delete-'.bin2hex(random_bytes(4)).'.sqlite';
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

    public function test_delete_survives_a_write_committed_by_another_connection(): void
    {
        $this->assertSame('wal', strtolower((string) DB::selectOne('PRAGMA journal_mode')->journal_mode));

        $pair = sodium_crypto_sign_seed_keypair(str_repeat("\x05", SODIUM_CRYPTO_SIGN_SEEDBYTES));
        $publicKey = Base64Url::encode(sodium_crypto_sign_publickey($pair));
        $keyId = RatingKey::query()->insertGetId(['public_key' => $publicKey, 'enrolled_at' => now()]);
        Rating::query()->insert(['rating_key_id' => $keyId, 'show_id' => 1, 'stars' => 4, 'signed_at' => 1_800_000_000, 'updated_at' => now()]);

        // Another process (the scheduler, another request) commits just before the delete's
        // first statement on ratings, so after anything the delete has read.
        $other = new PDO("sqlite:{$this->file}");
        $other->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
        $wrote = false;
        DB::beforeExecuting(function (string $query) use ($other, &$wrote) {
            if (! $wrote && str_starts_with($query, 'delete from "ratings"')) {
                $wrote = true;
                $other->exec("INSERT INTO ratings_limits (key, value, expiration) VALUES ('other', 'i:1;', 1)");
            }
        });

        $timestamp = 1_800_000_000;
        $response = $this->json('DELETE', '/api/ratings', [
            'publicKey' => $publicKey,
            'timestamp' => $timestamp,
            'signature' => Base64Url::encode(sodium_crypto_sign_detached(
                "lwtv-delete:v1:{$publicKey}:{$timestamp}",
                sodium_crypto_sign_secretkey($pair),
            )),
        ]);

        $this->assertTrue($wrote);
        $response->assertOk();
        $this->assertSame('{"deleted":true}', $response->getContent());
        $this->assertSame(0, Rating::count());
        $this->assertSame(0, RatingKey::count());
    }
}
