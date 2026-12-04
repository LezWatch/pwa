<?php

namespace Tests\Feature;

use App\Models\Rating;
use App\Models\RatingKey;
use App\Models\Show;
use App\Ratings\Base64Url;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Log;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

class RatingsWithdrawTest extends TestCase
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

    public function test_withdraw_clears_the_vote_and_keeps_its_timestamp(): void
    {
        $this->vote()->assertOk();

        $response = $this->withdraw(timestamp: $this->now + 1);

        $response->assertOk();
        $this->assertSame('{"withdrawn":true}', $response->getContent());
        $this->assertEmpty($response->headers->getCookies());
        $this->assertSame(1, Rating::count());
        $row = Rating::first();
        $this->assertNull($row->stars);
        $this->assertSame($this->now + 1, $row->signed_at);
    }

    public function test_withdraw_with_no_vote_leaves_a_marker(): void
    {
        $this->withdraw()->assertOk();

        $this->assertSame(1, Rating::count());
        $this->assertNull(Rating::first()->stars);
    }

    public function test_an_older_vote_cannot_bring_a_withdrawn_vote_back(): void
    {
        $this->vote()->assertOk();
        $this->withdraw(timestamp: $this->now + 1)->assertOk();

        $this->vote(timestamp: $this->now)->assertStatus(409)->assertJson(['error' => 'stale_timestamp']);
        $this->assertNull(Rating::first()->stars);
    }

    public function test_a_newer_vote_after_withdraw_is_saved(): void
    {
        $this->vote()->assertOk();
        $this->withdraw(timestamp: $this->now + 1)->assertOk();

        $this->vote(stars: 2, timestamp: $this->now + 2)->assertOk()->assertExactJson(['saved' => true]);
        $this->assertSame(2, Rating::first()->stars);
    }

    public function test_a_withdraw_older_than_the_vote_is_stale(): void
    {
        $this->vote(timestamp: $this->now + 1)->assertOk();

        $this->withdraw(timestamp: $this->now)->assertStatus(409)->assertJson(['error' => 'stale_timestamp']);
        $this->assertSame(4, Rating::first()->stars);
    }

    public function test_exact_resend_is_duplicate(): void
    {
        $this->withdraw()->assertOk();

        $this->withdraw()->assertOk()->assertExactJson(['withdrawn' => true, 'duplicate' => true]);
    }

    public function test_a_vote_signature_is_not_a_withdraw_signature(): void
    {
        $this->vote()->assertOk();
        $body = $this->body();
        $body['signature'] = Base64Url::encode(sodium_crypto_sign_detached(
            "lwtv-rating:v1:1:4:{$this->now}",
            $this->secretKey,
        ));

        $this->postJson('/api/ratings/withdraw', $body)->assertStatus(401)->assertJson(['error' => 'invalid_signature']);
        $this->assertSame(4, Rating::first()->stars);
    }

    public function test_unknown_key_is_refused(): void
    {
        RatingKey::query()->delete();

        $this->withdraw()->assertStatus(401)->assertJson(['error' => 'unknown_key']);
        $this->assertSame(0, Rating::count());
    }

    public function test_timestamp_outside_the_window_is_clock_skew(): void
    {
        $this->withdraw(timestamp: $this->now + 9999)->assertStatus(409)->assertJson(['error' => 'clock_skew']);
    }

    public function test_a_show_gone_from_the_catalogue_can_still_be_withdrawn(): void
    {
        $this->vote()->assertOk();
        Show::query()->delete();

        $this->withdraw(timestamp: $this->now + 1)->assertOk();
        $this->assertNull(Rating::first()->stars);
    }

    public function test_bad_shapes_are_invalid_request(): void
    {
        $this->postJson('/api/ratings/withdraw', ['showId' => 1])->assertStatus(422)->assertJson(['error' => 'invalid_request']);
        $this->postJson('/api/ratings/withdraw', ['showId' => '1'] + $this->body())->assertStatus(422);
    }

    public function test_delete_my_data_removes_withdraw_markers_too(): void
    {
        $this->withdraw()->assertOk();
        $timestamp = $this->now;

        $this->deleteJson('/api/ratings', [
            'publicKey' => $this->publicKey,
            'timestamp' => $timestamp,
            'signature' => Base64Url::encode(sodium_crypto_sign_detached(
                "lwtv-delete:v1:{$this->publicKey}:{$timestamp}",
                $this->secretKey,
            )),
        ])->assertOk();

        $this->assertSame(0, Rating::count());
    }

    public function test_nothing_is_logged(): void
    {
        Log::spy();

        $this->withdraw()->assertOk();
        $this->withdraw()->assertOk();
        $this->withdraw(timestamp: $this->now + 9999)->assertStatus(409);
        $this->postJson('/api/ratings/withdraw', [])->assertStatus(422);

        foreach (['emergency', 'alert', 'critical', 'error', 'warning', 'notice', 'info', 'debug', 'log', 'write', 'channel', 'stack', 'build'] as $method) {
            Log::shouldNotHaveReceived($method);
        }
    }

    private function body(int $showId = 1, ?int $timestamp = null): array
    {
        $timestamp ??= $this->now;

        return [
            'showId' => $showId,
            'timestamp' => $timestamp,
            'publicKey' => $this->publicKey,
            'signature' => Base64Url::encode(sodium_crypto_sign_detached(
                "lwtv-withdraw:v1:{$showId}:{$timestamp}",
                $this->secretKey,
            )),
        ];
    }

    private function withdraw(int $showId = 1, ?int $timestamp = null): TestResponse
    {
        return $this->postJson('/api/ratings/withdraw', $this->body($showId, $timestamp));
    }

    private function vote(int $stars = 4, ?int $timestamp = null): TestResponse
    {
        $timestamp ??= $this->now;

        return $this->postJson('/api/ratings', [
            'showId' => 1,
            'stars' => $stars,
            'timestamp' => $timestamp,
            'publicKey' => $this->publicKey,
            'signature' => Base64Url::encode(sodium_crypto_sign_detached(
                "lwtv-rating:v1:1:{$stars}:{$timestamp}",
                $this->secretKey,
            )),
        ]);
    }
}
