<?php

namespace Tests\Feature;

use App\Models\Rating;
use App\Models\RatingKey;
use App\Models\Show;
use App\Ratings\Base64Url;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

class RatingsDeleteTest extends TestCase
{
    use RefreshDatabase;

    private string $secretKey;

    private string $publicKey;

    private int $now;

    protected function setUp(): void
    {
        parent::setUp();

        $vectors = json_decode((string) file_get_contents(base_path('tests/Fixtures/ratings/vectors.json')), true);
        $pair = sodium_crypto_sign_seed_keypair(hex2bin($vectors['seedHex']));
        $this->secretKey = sodium_crypto_sign_secretkey($pair);
        $this->publicKey = Base64Url::encode(sodium_crypto_sign_publickey($pair));

        Carbon::setTestNow(Carbon::createFromTimestamp(1_800_000_000));
        $this->now = 1_800_000_000;

        RatingKey::query()->insert(['public_key' => $this->publicKey, 'enrolled_at' => now()]);
        foreach ([1, 2] as $id) {
            Show::create(['id' => $id, 'title' => "Show {$id}", 'slug' => "show-{$id}", 'url' => "https://lwtv.local/show/show-{$id}/", 'on_air' => false]);
        }
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();

        parent::tearDown();
    }

    public function test_delete_removes_key_and_votes(): void
    {
        $this->vote(1)->assertOk();
        $this->vote(2)->assertOk();
        $this->assertSame(2, Rating::count());

        $response = $this->deleteRatings();

        $response->assertOk();
        $this->assertSame('{"deleted":true}', $response->getContent());
        $this->assertEmpty($response->headers->getCookies());
        $this->assertSame(0, Rating::count());
        $this->assertSame(0, RatingKey::count());
    }

    public function test_delete_unknown_key_is_200(): void
    {
        [$secret, $public] = $this->otherPair();

        $response = $this->deleteRatings(secretKey: $secret, publicKey: $public);

        $response->assertOk();
        $this->assertSame('{"deleted":true}', $response->getContent());
        $this->assertSame(1, RatingKey::count());
    }

    public function test_delete_twice_is_200(): void
    {
        $this->vote(1)->assertOk();

        $first = $this->deleteRatings();
        $second = $this->deleteRatings();

        $first->assertOk();
        $second->assertOk();
        $this->assertSame('{"deleted":true}', $first->getContent());
        $this->assertSame('{"deleted":true}', $second->getContent());
        $this->assertSame(0, RatingKey::count());
    }

    public function test_delete_bad_signature_is_401_and_keeps_data(): void
    {
        $this->vote(1)->assertOk();

        // Signed by the right key, but over a vote's message, not a delete's.
        $body = $this->body();
        $body['signature'] = Base64Url::encode(sodium_crypto_sign_detached("lwtv-rating:v1:1:4:{$this->now}", $this->secretKey));
        $response = $this->json('DELETE', '/api/ratings', $body);

        $response->assertStatus(401);
        $this->assertSame('{"error":"invalid_signature"}', $response->getContent());
        $this->assertSame(1, Rating::count());
        $this->assertSame(1, RatingKey::count());
    }

    public function test_delete_clock_skew_is_409(): void
    {
        $this->vote(1)->assertOk();

        foreach ([$this->now - 601, $this->now + 601] as $timestamp) {
            $response = $this->deleteRatings(timestamp: $timestamp);
            $response->assertStatus(409);
            $this->assertSame('{"error":"clock_skew"}', $response->getContent());
        }
        $this->assertSame(1, Rating::count());
        $this->assertSame(1, RatingKey::count());

        $response = $this->deleteRatings(timestamp: $this->now - 600);
        $response->assertOk();
        $this->assertSame('{"deleted":true}', $response->getContent());
    }

    public function test_delete_bad_shape_is_invalid_request(): void
    {
        $stringTimestamp = $this->body();
        $stringTimestamp['timestamp'] = (string) $this->now;

        foreach ([['publicKey' => $this->publicKey], $stringTimestamp] as $body) {
            $response = $this->json('DELETE', '/api/ratings', $body);

            $response->assertStatus(422);
            $this->assertSame('{"error":"invalid_request"}', $response->getContent());
        }
        $this->assertSame(1, RatingKey::count());
    }

    public function test_delete_leaves_other_keys_alone(): void
    {
        [$otherSecret, $otherPublic] = $this->otherPair();
        RatingKey::query()->insert(['public_key' => $otherPublic, 'enrolled_at' => now()]);
        $this->vote(1)->assertOk();
        $this->vote(1, secretKey: $otherSecret, publicKey: $otherPublic)->assertOk();
        $this->vote(2, secretKey: $otherSecret, publicKey: $otherPublic)->assertOk();

        $this->deleteRatings()->assertOk();

        $this->assertSame([$otherPublic], RatingKey::query()->pluck('public_key')->all());
        $otherId = RatingKey::query()->value('id');
        $this->assertSame(2, Rating::query()->where('rating_key_id', $otherId)->count());
        $this->assertSame(2, Rating::count());
    }

    public function test_delete_per_ip_limit(): void
    {
        config(['ratings.limits.delete_per_ip' => 2]);

        $this->deleteRatings()->assertOk();
        $this->deleteRatings()->assertOk();

        // Comes first: even a body that isn't JSON is counted out.
        $response = $this->call('DELETE', '/api/ratings', [], [], [], ['CONTENT_TYPE' => 'application/json'], 'nope');
        $response->assertStatus(429);
        $this->assertSame('{"error":"too_many_requests"}', $response->getContent());
        $this->assertTrue($response->headers->has('Retry-After'));
    }

    public function test_delete_clears_the_key_limit_counter(): void
    {
        $this->vote(1)->assertOk();
        $this->vote(2)->assertOk();
        $this->assertNotSame(0, $this->limitRows('votes_per_key'));

        $this->deleteRatings()->assertOk();

        $this->assertSame(0, $this->limitRows('votes_per_key'));
        // The per-address counters are not the key's and stay until they expire.
        $this->assertNotSame(0, $this->limitRows('votes_per_ip'));
    }

    public function test_delete_removes_votes_without_foreign_keys(): void
    {
        $this->vote(1)->assertOk();
        $this->vote(2)->assertOk();

        // PRAGMA foreign_keys is a no-op inside a transaction, and RefreshDatabase wraps
        // the test in one. Step out of it, and wipe what that commits before stepping back in.
        while (DB::transactionLevel() > 0) {
            DB::commit();
        }

        try {
            DB::statement('PRAGMA foreign_keys = OFF');
            $this->assertSame(0, (int) DB::selectOne('PRAGMA foreign_keys')->foreign_keys);

            $response = $this->deleteRatings();

            $response->assertOk();
            $this->assertSame('{"deleted":true}', $response->getContent());
            $this->assertSame(0, Rating::count());
            $this->assertSame(0, RatingKey::count());
        } finally {
            foreach (['ratings', 'rating_keys', 'shows', 'ratings_limits'] as $table) {
                DB::table($table)->delete();
            }
            if (DB::table('sqlite_master')->where('name', 'sqlite_sequence')->exists()) {
                DB::table('sqlite_sequence')->delete();
            }
            DB::statement('PRAGMA foreign_keys = ON');
            DB::beginTransaction();
        }
    }

    public function test_nothing_is_logged(): void
    {
        Log::spy();

        $this->vote(1)->assertOk();
        $this->deleteRatings()->assertOk();
        $this->deleteRatings()->assertOk();
        $this->deleteRatings(timestamp: $this->now + 9999)->assertStatus(409);
        $body = $this->body();
        $body['signature'] = Base64Url::encode(random_bytes(64));
        $this->json('DELETE', '/api/ratings', $body)->assertStatus(401);
        $this->json('DELETE', '/api/ratings', ['publicKey' => 'x'])->assertStatus(422);

        foreach (['emergency', 'alert', 'critical', 'error', 'warning', 'notice', 'info', 'debug', 'log', 'write', 'channel', 'stack', 'build'] as $method) {
            Log::shouldNotHaveReceived($method);
        }
    }

    private function limitRows(string $bucket): int
    {
        return DB::table('ratings_limits')->where('key', 'like', "%{$bucket}:%")->count();
    }

    /** @return array{string, string} secret key, base64url public key */
    private function otherPair(): array
    {
        $pair = sodium_crypto_sign_seed_keypair(str_repeat("\x07", SODIUM_CRYPTO_SIGN_SEEDBYTES));

        return [sodium_crypto_sign_secretkey($pair), Base64Url::encode(sodium_crypto_sign_publickey($pair))];
    }

    private function body(?int $timestamp = null, ?string $secretKey = null, ?string $publicKey = null): array
    {
        $timestamp ??= $this->now;
        $publicKey ??= $this->publicKey;

        return [
            'publicKey' => $publicKey,
            'timestamp' => $timestamp,
            'signature' => Base64Url::encode(sodium_crypto_sign_detached(
                "lwtv-delete:v1:{$publicKey}:{$timestamp}",
                $secretKey ?? $this->secretKey,
            )),
        ];
    }

    private function deleteRatings(?int $timestamp = null, ?string $secretKey = null, ?string $publicKey = null): TestResponse
    {
        return $this->json('DELETE', '/api/ratings', $this->body($timestamp, $secretKey, $publicKey));
    }

    private function vote(int $showId, int $stars = 4, ?string $secretKey = null, ?string $publicKey = null): TestResponse
    {
        $publicKey ??= $this->publicKey;

        return $this->postJson('/api/ratings', [
            'showId' => $showId,
            'stars' => $stars,
            'timestamp' => $this->now,
            'publicKey' => $publicKey,
            'signature' => Base64Url::encode(sodium_crypto_sign_detached(
                "lwtv-rating:v1:{$showId}:{$stars}:{$this->now}",
                $secretKey ?? $this->secretKey,
            )),
        ]);
    }
}
