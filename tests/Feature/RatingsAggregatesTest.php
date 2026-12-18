<?php

namespace Tests\Feature;

use App\Models\Rating;
use App\Models\RatingKey;
use App\Ratings\Aggregates;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Log;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

class RatingsAggregatesTest extends TestCase
{
    use RefreshDatabase;

    private const SECRET = 'test-aggregates-secret';

    private int $nextKey = 0;

    protected function setUp(): void
    {
        parent::setUp();

        config(['ratings.aggregates_secret' => self::SECRET]);
        Carbon::setTestNow(Carbon::parse('2026-12-20T03:04:05Z'));
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();

        parent::tearDown();
    }

    public function test_a_show_needs_five_current_votes_to_be_listed(): void
    {
        $this->votes(1, [5, 5, 5, 5]);
        $this->votes(2, [4, 4, 4, 4, 4]);

        $shows = $this->fetch()->assertOk()->json('shows');

        $this->assertSame([2], array_column($shows, 'show_id'));
    }

    public function test_withdrawn_votes_do_not_count(): void
    {
        $this->votes(1, [5, 5, 5, 5, 5, null, null]);
        $this->votes(2, [5, 5, 5, 5, null]);

        $shows = $this->fetch()->json('shows');

        $this->assertSame([['show_id' => 1, 'votes' => 5, 'average' => 5.0, 'low' => 0, 'high' => 5, 'controversial' => false]], $shows);
    }

    public function test_totals_and_the_average_rounded_to_two_places(): void
    {
        $this->votes(7, [1, 2, 3, 4, 5, 5]);

        $show = $this->fetch()->json('shows.0');

        $this->assertSame(6, $show['votes']);
        $this->assertSame(3.33, $show['average']);
        $this->assertSame(2, $show['low']);
        $this->assertSame(3, $show['high']);
    }

    public function test_shows_are_sorted_by_id(): void
    {
        $this->votes(30, [3, 3, 3, 3, 3]);
        $this->votes(4, [3, 3, 3, 3, 3]);
        $this->votes(12, [3, 3, 3, 3, 3]);

        $this->assertSame([4, 12, 30], array_column($this->fetch()->json('shows'), 'show_id'));
    }

    public function test_the_floor_can_be_raised_but_not_set_below_five(): void
    {
        $this->assertSame(5, $this->floorFromEnv('2'));
        $this->assertSame(5, $this->floorFromEnv(''));
        $this->assertSame(12, $this->floorFromEnv('12'));
    }

    public function test_a_raised_floor_is_applied_and_reported(): void
    {
        config(['ratings.aggregates_floor' => 6]);
        $this->votes(1, [4, 4, 4, 4, 4]);
        $this->votes(2, [4, 4, 4, 4, 4, 4]);

        $response = $this->fetch();

        $this->assertSame(6, $response->json('floor'));
        $this->assertSame([2], array_column($response->json('shows'), 'show_id'));
    }

    public function test_controversial_needs_thirty_percent_at_each_end(): void
    {
        $this->assertTrue(Aggregates::controversial(10, 3, 3, 30));
        $this->assertTrue(Aggregates::controversial(10, 5, 5, 30));
        $this->assertFalse(Aggregates::controversial(10, 3, 2, 30));
        $this->assertFalse(Aggregates::controversial(10, 2, 8, 30));
        $this->assertFalse(Aggregates::controversial(10, 0, 0, 30));
        $this->assertFalse(Aggregates::controversial(0, 0, 0, 30));
        // 2 in 7 is 28.6%, 3 in 7 is 42.9%.
        $this->assertFalse(Aggregates::controversial(7, 2, 3, 30));
        $this->assertTrue(Aggregates::controversial(7, 3, 3, 30));
    }

    public function test_the_endpoint_flags_a_split_show(): void
    {
        $this->votes(1, [1, 1, 1, 3, 3, 3, 3, 5, 5, 5]);
        $this->votes(2, [1, 1, 3, 3, 3, 3, 3, 5, 5, 5]);
        $this->votes(3, [3, 3, 3, 3, 3]);

        $flags = array_column($this->fetch()->json('shows'), 'controversial', 'show_id');

        $this->assertSame([1 => true, 2 => false, 3 => false], $flags);
    }

    public function test_the_response_holds_exactly_the_documented_keys(): void
    {
        $this->votes(1, [2, 3, 4, 5, 5]);

        $body = $this->fetch()->assertOk()->json();

        $this->assertSame(['schema_version', 'generated_at', 'floor', 'shows'], array_keys($body));
        $this->assertSame(1, $body['schema_version']);
        $this->assertSame('2026-12-20T03:04:05Z', $body['generated_at']);
        $this->assertSame(['show_id', 'votes', 'average', 'low', 'high', 'controversial'], array_keys($body['shows'][0]));
    }

    public function test_no_votes_lists_no_shows(): void
    {
        $this->assertSame([], $this->fetch()->assertOk()->json('shows'));
    }

    public function test_a_missing_or_wrong_secret_gets_an_empty_401(): void
    {
        $this->votes(1, [5, 5, 5, 5, 5]);

        foreach ([[], ['Authorization' => 'Bearer wrong'], ['Authorization' => self::SECRET]] as $headers) {
            $response = $this->getJson('/api/ratings/aggregates', $headers);
            $response->assertStatus(401);
            $this->assertSame('', $response->getContent());
        }
    }

    public function test_no_secret_configured_refuses_everyone(): void
    {
        config(['ratings.aggregates_secret' => '']);
        $this->votes(1, [5, 5, 5, 5, 5]);

        foreach (['', 'anything'] as $token) {
            $response = $this->getJson('/api/ratings/aggregates', ['Authorization' => 'Bearer '.$token]);
            $response->assertStatus(401);
            $this->assertSame('', $response->getContent());
        }
    }

    public function test_it_sets_no_cookies_and_writes_no_log(): void
    {
        Log::spy();
        $this->votes(1, [5, 5, 5, 5, 5]);

        $response = $this->fetch()->assertOk();

        $this->assertEmpty($response->headers->getCookies());
        Log::shouldNotHaveReceived('log');
        Log::shouldNotHaveReceived('info');
        Log::shouldNotHaveReceived('error');
    }

    private function fetch(): TestResponse
    {
        return $this->getJson('/api/ratings/aggregates', ['Authorization' => 'Bearer '.self::SECRET]);
    }

    /**
     * One key per vote, as on real phones. Null is a withdrawn vote.
     *
     * @param  list<int|null>  $stars
     */
    private function votes(int $showId, array $stars): void
    {
        foreach ($stars as $value) {
            $keyId = RatingKey::query()->insertGetId([
                'public_key' => 'key-'.(++$this->nextKey),
                'enrolled_at' => now()->startOfDay(),
            ]);
            Rating::query()->insert([
                'rating_key_id' => $keyId,
                'show_id' => $showId,
                'stars' => $value,
                'signed_at' => now()->timestamp,
                'updated_at' => now()->startOfDay(),
            ]);
        }
    }

    private function floorFromEnv(string $value): int
    {
        putenv("RATINGS_AGGREGATES_FLOOR={$value}");
        $_ENV['RATINGS_AGGREGATES_FLOOR'] = $value;

        try {
            return (require config_path('ratings.php'))['aggregates_floor'];
        } finally {
            putenv('RATINGS_AGGREGATES_FLOOR');
            unset($_ENV['RATINGS_AGGREGATES_FLOOR']);
        }
    }
}
