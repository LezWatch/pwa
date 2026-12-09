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

class RatingsVoteTest extends TestCase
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
        Show::create(['id' => 1, 'title' => 'Show', 'slug' => 'show', 'url' => 'https://lwtv.local/show/show/', 'on_air' => false]);
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();

        parent::tearDown();
    }

    public function test_first_vote_is_saved(): void
    {
        $response = $this->vote();

        $response->assertOk();
        $this->assertSame('{"saved":true}', $response->getContent());
        $this->assertEmpty($response->headers->getCookies());
        $this->assertSame(1, Rating::count());
        $row = Rating::first();
        $this->assertSame(4, $row->stars);
        $this->assertSame($this->now, $row->signed_at);
        $this->assertSame(1, $row->show_id);
    }

    public function test_vote_stores_the_day_only_but_signed_at_to_the_second(): void
    {
        $this->vote()->assertOk();
        $this->assertSame('2027-01-15 00:00:00', DB::table('ratings')->value('updated_at'));
        $this->assertSame($this->now, Rating::query()->value('signed_at'));

        // A newer vote, later the same day, rounds the same way.
        Carbon::setTestNow(Carbon::createFromTimestamp($this->now + 3600));
        $this->vote(stars: 5, timestamp: $this->now + 3600)->assertOk();
        $this->assertSame('2027-01-15 00:00:00', DB::table('ratings')->value('updated_at'));
        $this->assertSame($this->now + 3600, Rating::query()->value('signed_at'));
    }

    public function test_newer_vote_replaces(): void
    {
        $this->vote()->assertOk();

        $response = $this->vote(stars: 2, timestamp: $this->now + 1);

        $response->assertOk();
        $this->assertSame('{"saved":true}', $response->getContent());
        $this->assertSame(1, Rating::count());
        $this->assertSame(2, Rating::first()->stars);
        $this->assertSame($this->now + 1, Rating::first()->signed_at);
    }

    public function test_exact_resend_is_duplicate(): void
    {
        $this->vote()->assertOk();

        $response = $this->vote();

        $response->assertOk();
        $this->assertSame('{"saved":true,"duplicate":true}', $response->getContent());
        $this->assertSame(1, Rating::count());
    }

    public function test_same_second_different_stars_is_stale(): void
    {
        $this->vote()->assertOk();

        $response = $this->vote(stars: 5);

        $response->assertStatus(409);
        $this->assertSame('{"error":"stale_timestamp"}', $response->getContent());
        $this->assertSame(4, Rating::first()->stars);
    }

    public function test_older_vote_is_stale(): void
    {
        $this->vote()->assertOk();

        $response = $this->vote(stars: 1, timestamp: $this->now - 1);

        $response->assertStatus(409);
        $this->assertSame('{"error":"stale_timestamp"}', $response->getContent());
        $this->assertSame(4, Rating::first()->stars);
        $this->assertSame($this->now, Rating::first()->signed_at);
    }

    public function test_clock_skew_both_ways(): void
    {
        foreach ([$this->now - 601, $this->now + 601] as $timestamp) {
            $response = $this->vote(timestamp: $timestamp);
            $response->assertStatus(409);
            $this->assertSame('{"error":"clock_skew"}', $response->getContent());
        }
        $this->assertSame(0, Rating::count());

        $this->vote(timestamp: $this->now - 600)->assertOk();
        $this->vote(timestamp: $this->now + 600)->assertOk();
        $this->assertSame($this->now + 600, Rating::first()->signed_at);
    }

    public function test_unknown_key_is_401(): void
    {
        RatingKey::query()->delete();

        $response = $this->vote();

        $response->assertStatus(401);
        $this->assertSame('{"error":"unknown_key"}', $response->getContent());
    }

    public function test_key_deleted_mid_vote_is_unknown_key(): void
    {
        // The delete lands after store() has read the key id but before its transaction:
        // the show check is the last query in that gap.
        $deleted = false;
        DB::beforeExecuting(function (string $query) use (&$deleted) {
            if (! $deleted && str_contains($query, 'from "shows"')) {
                $deleted = true;
                RatingKey::query()->delete();
            }
        });

        $response = $this->vote();

        $this->assertTrue($deleted);
        $response->assertStatus(401);
        $this->assertSame('{"error":"unknown_key"}', $response->getContent());
        $this->assertSame(0, Rating::count());
    }

    public function test_bad_signature_is_401(): void
    {
        $body = $this->body();
        $body['signature'] = Base64Url::encode(sodium_crypto_sign_detached('lwtv-rating:v1:1:3:'.$this->now, $this->secretKey));

        $response = $this->postJson('/api/ratings', $body);

        $response->assertStatus(401);
        $this->assertSame('{"error":"invalid_signature"}', $response->getContent());
        $this->assertSame(0, Rating::count());
    }

    public function test_unknown_show_is_422(): void
    {
        $response = $this->vote(showId: 99);

        $response->assertStatus(422);
        $this->assertSame('{"error":"unknown_show"}', $response->getContent());
        $this->assertSame(0, Rating::count());
    }

    public function test_stars_out_of_range_is_invalid_request(): void
    {
        foreach ([0, 6, '4'] as $stars) {
            $body = $this->body() + [];
            $body['stars'] = $stars;

            $response = $this->postJson('/api/ratings', $body);

            $response->assertStatus(422);
            $this->assertSame('{"error":"invalid_request"}', $response->getContent());
        }
    }

    public function test_per_key_limit_counts_only_after_signature(): void
    {
        config(['ratings.limits.votes_per_key' => 2]);

        $bad = $this->body();
        $bad['signature'] = Base64Url::encode(random_bytes(64));
        for ($i = 0; $i < 3; $i++) {
            $this->postJson('/api/ratings', $bad)->assertStatus(401);
        }

        $this->vote(timestamp: $this->now)->assertOk();
        $this->vote(timestamp: $this->now + 1)->assertOk();

        $response = $this->vote(timestamp: $this->now + 2);
        $response->assertStatus(429);
        $this->assertSame('{"error":"too_many_requests"}', $response->getContent());
        $this->assertTrue($response->headers->has('Retry-After'));
    }

    public function test_per_key_limit_ignores_stale_replays(): void
    {
        config(['ratings.limits.votes_per_key' => 2]);

        for ($i = 0; $i < 3; $i++) {
            $response = $this->vote(timestamp: $this->now - 601);
            $response->assertStatus(409);
            $this->assertSame('{"error":"clock_skew"}', $response->getContent());
        }

        $this->vote(timestamp: $this->now)->assertOk();
        $this->vote(timestamp: $this->now + 1)->assertOk();
    }

    public function test_per_ip_limit_comes_first(): void
    {
        config(['ratings.limits.votes_per_ip' => 1]);

        $this->vote()->assertOk();

        $this->call('POST', '/api/ratings', [], [], [], ['CONTENT_TYPE' => 'application/json'], 'nope')
            ->assertStatus(429);
    }

    public function test_response_has_date_header(): void
    {
        $this->assertTrue($this->vote()->headers->has('Date'));
        $this->assertTrue($this->vote(stars: 5)->headers->has('Date'));
        $this->assertTrue($this->vote(showId: 99)->headers->has('Date'));
    }

    public function test_nothing_is_logged(): void
    {
        Log::spy();

        $this->vote()->assertOk();
        $this->vote()->assertOk();
        $this->vote(stars: 5)->assertStatus(409);
        $this->vote(timestamp: $this->now + 9999)->assertStatus(409);
        $this->vote(showId: 99)->assertStatus(422);
        $this->postJson('/api/ratings', ['stars' => 9])->assertStatus(422);

        foreach (['emergency', 'alert', 'critical', 'error', 'warning', 'notice', 'info', 'debug', 'log', 'write', 'channel', 'stack', 'build'] as $method) {
            Log::shouldNotHaveReceived($method);
        }
    }

    private function body(int $showId = 1, int $stars = 4, ?int $timestamp = null): array
    {
        $timestamp ??= $this->now;

        return [
            'showId' => $showId,
            'stars' => $stars,
            'timestamp' => $timestamp,
            'publicKey' => $this->publicKey,
            'signature' => Base64Url::encode(sodium_crypto_sign_detached(
                "lwtv-rating:v1:{$showId}:{$stars}:{$timestamp}",
                $this->secretKey,
            )),
        ];
    }

    private function vote(int $showId = 1, int $stars = 4, ?int $timestamp = null): TestResponse
    {
        return $this->postJson('/api/ratings', $this->body($showId, $stars, $timestamp));
    }
}
