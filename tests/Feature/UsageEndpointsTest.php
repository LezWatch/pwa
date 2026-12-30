<?php

namespace Tests\Feature;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Exceptions;
use Illuminate\Support\Facades\Schema;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

/**
 * The anonymous usage and error counts (#171): POST /api/usage and POST /api/usage/errors.
 * The server only adds to single totals, works out the week and the day from its own
 * clock, and refuses anything beyond the fixed shape without counting it.
 */
class UsageEndpointsTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        // A Wednesday. Its ISO week starts on Monday 2026-12-07; the week before on 2026-11-30.
        $this->travelTo('2026-12-09 15:42:17');
    }

    private function ping(array|string $body, string $from = '203.0.113.5'): TestResponse
    {
        return $this->send('/api/usage', $body, $from);
    }

    private function errors(array|string $body, string $from = '203.0.113.5'): TestResponse
    {
        return $this->send('/api/usage/errors', $body, $from);
    }

    private function send(string $uri, array|string $body, string $from): TestResponse
    {
        $content = is_string($body) ? $body : json_encode($body);

        return $this->withServerVariables(['REMOTE_ADDR' => $from])
            ->call('POST', $uri, [], [], [], ['CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json'], $content);
    }

    /** @return list<array{string, string, string, int}> */
    private function weekly(): array
    {
        return DB::table('usage_weekly')->orderBy('week')->orderBy('dimension')->orderBy('value')->get()
            ->map(fn ($r) => [substr($r->week, 0, 10), $r->dimension, $r->value, (int) $r->count])->all();
    }

    /** @return list<array{string, string, string, int}> */
    private function daily(): array
    {
        return DB::table('usage_errors_daily')->orderBy('day')->orderBy('version')->orderBy('kind')->get()
            ->map(fn ($r) => [substr($r->day, 0, 10), $r->version, $r->kind, (int) $r->count])->all();
    }

    public function test_a_ping_adds_one_to_each_single_total(): void
    {
        $this->ping(['version' => '0.5.1', 'installed' => true, 'features' => ['filters', 'rated']])
            ->assertNoContent()
            ->assertHeader('Cache-Control', 'no-store, private');

        $this->assertSame([
            ['2026-11-30', 'feature', 'filters', 1],
            ['2026-11-30', 'feature', 'rated', 1],
            ['2026-12-07', 'installed', 'true', 1],
            ['2026-12-07', 'version', '0.5.1', 1],
        ], $this->weekly());
    }

    public function test_pings_add_up_and_never_store_a_combination(): void
    {
        $this->ping(['version' => '0.5.1', 'installed' => true, 'features' => ['rated']])->assertNoContent();
        $this->ping(['version' => '0.5.1', 'installed' => false, 'features' => []])->assertNoContent();
        $this->ping(['version' => '0.5.0', 'installed' => false, 'features' => ['rated', 'help']])->assertNoContent();

        $this->assertSame([
            ['2026-11-30', 'feature', 'help', 1],
            ['2026-11-30', 'feature', 'rated', 2],
            ['2026-12-07', 'installed', 'false', 2],
            ['2026-12-07', 'installed', 'true', 1],
            ['2026-12-07', 'version', '0.5.0', 1],
            ['2026-12-07', 'version', '0.5.1', 2],
        ], $this->weekly());
    }

    public function test_every_feature_on_the_list_is_accepted(): void
    {
        $all = ['filters', 'show', 'watched', 'rated', 'backup', 'help', 'search', 'tonight'];
        $this->ping(['version' => '0.5.1', 'installed' => true, 'features' => $all])->assertNoContent();

        $this->assertSame(8, DB::table('usage_weekly')->where('dimension', 'feature')->count());
    }

    public function test_the_week_is_the_servers_utc_monday(): void
    {
        // Sunday 23:59:59 UTC is still the week of Monday 2026-12-07.
        $this->travelTo('2026-12-13 23:59:59');
        $this->ping(['version' => '0.5.1', 'installed' => true, 'features' => ['show']])->assertNoContent();

        // A second later it is the next week, and the flags belong to the week before it.
        $this->travelTo('2026-12-14 00:00:00');
        $this->ping(['version' => '0.5.1', 'installed' => true, 'features' => ['show']])->assertNoContent();

        $this->assertSame([
            ['2026-11-30', 'feature', 'show', 1],
            ['2026-12-07', 'feature', 'show', 1],
            ['2026-12-07', 'installed', 'true', 1],
            ['2026-12-07', 'version', '0.5.1', 1],
            ['2026-12-14', 'installed', 'true', 1],
            ['2026-12-14', 'version', '0.5.1', 1],
        ], $this->weekly());
    }

    public function test_an_error_count_adds_one_per_kind_for_the_servers_utc_day(): void
    {
        $this->errors(['version' => '0.5.1', 'kinds' => ['catalogue', 'store']])
            ->assertNoContent()
            ->assertHeader('Cache-Control', 'no-store, private');
        $this->errors(['version' => '0.5.1', 'kinds' => ['store']])->assertNoContent();

        $this->travelTo('2026-12-10 00:00:01');
        $this->errors(['version' => '0.5.0', 'kinds' => ['rating', 'worker', 'other']])->assertNoContent();

        $this->assertSame([
            ['2026-12-09', '0.5.1', 'catalogue', 1],
            ['2026-12-09', '0.5.1', 'store', 2],
            ['2026-12-10', '0.5.0', 'other', 1],
            ['2026-12-10', '0.5.0', 'rating', 1],
            ['2026-12-10', '0.5.0', 'worker', 1],
        ], $this->daily());
    }

    /** @return array<string, array{string}> */
    public static function badPings(): array
    {
        $ok = ['version' => '0.5.1', 'installed' => true, 'features' => ['rated']];

        return [
            'not json' => ['{"version":'],
            'a list' => [json_encode([$ok])],
            'a string' => ['"hello"'],
            'empty object' => ['{}'],
            'missing version' => [json_encode(array_diff_key($ok, ['version' => 1]))],
            'missing installed' => [json_encode(array_diff_key($ok, ['installed' => 1]))],
            'missing features' => [json_encode(array_diff_key($ok, ['features' => 1]))],
            'an extra field' => [json_encode($ok + ['id' => 'abc'])],
            'a timestamp' => [json_encode($ok + ['sentAt' => 1765294937])],
            'version as a number' => [json_encode(['version' => 5] + $ok)],
            'version with a v' => [json_encode(['version' => 'v0.5.1'] + $ok)],
            'version with two parts' => [json_encode(['version' => '0.5'] + $ok)],
            'version with a leading zero' => [json_encode(['version' => '0.05.1'] + $ok)],
            'version with a pre-release' => [json_encode(['version' => '0.5.1-beta'] + $ok)],
            'version with build text' => [json_encode(['version' => '0.5.1+abc'] + $ok)],
            'version with a newline' => [json_encode(['version' => "0.5.1\n"] + $ok)],
            'installed as a string' => [json_encode(['installed' => 'true'] + $ok)],
            'installed as a number' => [json_encode(['installed' => 1] + $ok)],
            'installed as null' => [json_encode(['installed' => null] + $ok)],
            'features as a string' => [json_encode(['features' => 'rated'] + $ok)],
            'features as an object' => [json_encode(['features' => ['a' => 'rated']] + $ok)],
            'an unknown feature' => [json_encode(['features' => ['rated', 'tropes']] + $ok)],
            'a filter value' => [json_encode(['features' => ['US']] + $ok)],
            'a show id' => [json_encode(['features' => [1234]] + $ok)],
            'a duplicate feature' => [json_encode(['features' => ['rated', 'rated']] + $ok)],
            'a nested feature' => [json_encode(['features' => [['rated']]] + $ok)],
        ];
    }

    #[DataProvider('badPings')]
    public function test_a_bad_ping_is_refused_and_counts_nothing(string $body): void
    {
        Exceptions::fake();

        $this->ping($body)->assertStatus(422)->assertExactJson(['error' => 'invalid_request']);

        $this->assertSame([], $this->weekly());
        Exceptions::assertNothingReported();
    }

    /** @return array<string, array{string}> */
    public static function badErrorCounts(): array
    {
        $ok = ['version' => '0.5.1', 'kinds' => ['store']];

        return [
            'not json' => ['nope'],
            'empty object' => ['{}'],
            'missing version' => [json_encode(['kinds' => ['store']])],
            'missing kinds' => [json_encode(['version' => '0.5.1'])],
            'no kinds' => [json_encode(['kinds' => []] + $ok)],
            'an unknown kind' => [json_encode(['kinds' => ['network']] + $ok)],
            'an error message' => [json_encode(['kinds' => ['TypeError: x is undefined']] + $ok)],
            'a duplicate kind' => [json_encode(['kinds' => ['store', 'store']] + $ok)],
            'kinds as an object' => [json_encode(['kinds' => ['store' => 1]] + $ok)],
            'a bad version' => [json_encode(['version' => 'latest'] + $ok)],
            'an extra field' => [json_encode($ok + ['message' => 'boom'])],
            'a ping body' => [json_encode(['version' => '0.5.1', 'installed' => true, 'features' => []])],
        ];
    }

    #[DataProvider('badErrorCounts')]
    public function test_a_bad_error_count_is_refused_and_counts_nothing(string $body): void
    {
        Exceptions::fake();

        $this->errors($body)->assertStatus(422)->assertExactJson(['error' => 'invalid_request']);

        $this->assertSame([], $this->daily());
        Exceptions::assertNothingReported();
    }

    public function test_only_post_is_routed(): void
    {
        $this->getJson('/api/usage')->assertStatus(405);
        $this->getJson('/api/usage/errors')->assertStatus(405);
    }

    /** @return array<string, array{string, string, array<string, mixed>}> */
    public static function routes(): array
    {
        return [
            'ping' => ['ping_per_ip', '/api/usage', ['version' => '0.5.1', 'installed' => true, 'features' => []]],
            'errors' => ['errors_per_ip', '/api/usage/errors', ['version' => '0.5.1', 'kinds' => ['other']]],
        ];
    }

    #[DataProvider('routes')]
    public function test_ten_an_hour_per_address(string $bucket, string $uri, array $body): void
    {
        $this->assertSame(10, config("usage.limits.{$bucket}"));
        Exceptions::fake();

        for ($i = 0; $i < 10; $i++) {
            $this->send($uri, $body, '203.0.113.5')->assertNoContent();
        }
        $this->send($uri, $body, '203.0.113.5')->assertStatus(429)->assertHeader('Retry-After');

        // Another address has its own allowance.
        $this->send($uri, $body, '203.0.113.6')->assertNoContent();

        // The refused request counted nothing: ten from one address, one from the other.
        $table = $uri === '/api/usage' ? 'usage_weekly' : 'usage_errors_daily';
        $this->assertSame(11, (int) DB::table($table)->max('count'));
        Exceptions::assertNothingReported();

        // The allowance comes back after the hour.
        $this->travel(61)->minutes();
        $this->send($uri, $body, '203.0.113.5')->assertNoContent();
    }

    #[DataProvider('routes')]
    public function test_an_ipv6_64_shares_one_allowance(string $bucket, string $uri, array $body): void
    {
        config(["usage.limits.{$bucket}" => 1]);

        $this->send($uri, $body, '2001:db8:1:2::1')->assertNoContent();
        $this->send($uri, $body, '2001:db8:1:2:dead:beef:0:1')->assertStatus(429);
        $this->send($uri, $body, '2001:db8:1:3::1')->assertNoContent();
    }

    public function test_the_two_endpoints_have_separate_allowances(): void
    {
        config(['usage.limits.ping_per_ip' => 1, 'usage.limits.errors_per_ip' => 1]);

        $this->ping(['version' => '0.5.1', 'installed' => true, 'features' => []])->assertNoContent();
        $this->errors(['version' => '0.5.1', 'kinds' => ['other']])->assertNoContent();
        $this->ping(['version' => '0.5.1', 'installed' => true, 'features' => []])->assertStatus(429);
    }

    public function test_the_limit_is_checked_before_the_body(): void
    {
        config(['usage.limits.ping_per_ip' => 1]);

        $this->ping('garbage')->assertStatus(422);
        $this->ping(['version' => '0.5.1', 'installed' => true, 'features' => []])->assertStatus(429);
        $this->assertSame([], $this->weekly());
    }

    public function test_the_rate_limit_counter_never_holds_the_address(): void
    {
        $this->ping(['version' => '0.5.1', 'installed' => true, 'features' => []], '203.0.113.77')->assertNoContent();

        $keys = DB::table('ratings_limits')->pluck('key')->implode(' ');
        $this->assertStringContainsString('usage_per_ip:', $keys);
        $this->assertStringNotContainsString('203.0.113.77', $keys);
    }

    public function test_the_tables_hold_only_totals(): void
    {
        // No id, no timestamps, nothing that could name a phone or line up with a log line.
        $this->assertSame(['count', 'dimension', 'value', 'week'], $this->columns('usage_weekly'));
        $this->assertSame(['count', 'day', 'kind', 'version'], $this->columns('usage_errors_daily'));
    }

    /** @return list<string> */
    private function columns(string $table): array
    {
        $columns = Schema::getColumnListing($table);
        sort($columns);

        return $columns;
    }

    public function test_a_response_sets_no_cookies(): void
    {
        $ping = $this->ping(['version' => '0.5.1', 'installed' => true, 'features' => []]);
        $errors = $this->errors(['version' => '0.5.1', 'kinds' => ['other']]);
        $bad = $this->ping('{}');

        foreach ([$ping, $errors, $bad] as $response) {
            $this->assertSame([], $response->headers->getCookies());
        }
    }
}
