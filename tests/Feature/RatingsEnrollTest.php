<?php

namespace Tests\Feature;

use App\Models\RatingKey;
use App\Ratings\Base64Url;
use App\Ratings\Puzzle;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

class RatingsEnrollTest extends TestCase
{
    use RefreshDatabase;

    /** Raw secret key from the fixture's published test seed. */
    private string $secretKey;

    private string $publicKey;

    protected function setUp(): void
    {
        parent::setUp();

        config(['ratings.pow_bits' => 4]);

        $vectors = json_decode((string) file_get_contents(base_path('tests/Fixtures/ratings/vectors.json')), true);
        $pair = sodium_crypto_sign_seed_keypair(hex2bin($vectors['seedHex']));
        $this->secretKey = sodium_crypto_sign_secretkey($pair);
        $this->publicKey = Base64Url::encode(sodium_crypto_sign_publickey($pair));
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();

        parent::tearDown();
    }

    public function test_challenge_returns_token_and_difficulty_uncached(): void
    {
        $response = $this->getJson('/api/enroll/challenge');

        $response->assertOk();
        $this->assertSame(['token', 'difficulty'], array_keys($response->json()));
        $this->assertIsString($response->json('token'));
        $this->assertSame(4, $response->json('difficulty'));
        $this->assertTrue(app(Puzzle::class)->validToken($response->json('token')));
        $this->assertStringContainsString('no-store', (string) $response->headers->get('Cache-Control'));
        $this->assertEmpty($response->headers->getCookies());
    }

    public function test_enroll_new_key_is_201_and_stores_only_the_key(): void
    {
        $response = $this->enroll($this->body());

        $response->assertStatus(201);
        $this->assertSame('{"enrolled":true}', $response->getContent());
        $this->assertEmpty($response->headers->getCookies());

        $rows = RatingKey::all();
        $this->assertCount(1, $rows);
        $this->assertSame($this->publicKey, $rows[0]->public_key);
        $this->assertNotNull($rows[0]->enrolled_at);
        $this->assertSame(['id', 'public_key', 'enrolled_at'], array_keys($rows[0]->getAttributes()));
    }

    public function test_enroll_stores_the_day_only(): void
    {
        Carbon::setTestNow(Carbon::create(2026, 12, 9, 14, 37, 21, 'UTC'));

        $this->enroll($this->body())->assertStatus(201);

        $this->assertSame('2026-12-09 00:00:00', DB::table('rating_keys')->value('enrolled_at'));
    }

    public function test_enroll_known_key_is_200(): void
    {
        $this->enroll($this->body())->assertStatus(201);

        $response = $this->enroll($this->body());

        $response->assertOk();
        $this->assertSame('{"enrolled":true}', $response->getContent());
        $this->assertSame(1, RatingKey::count());
    }

    public function test_concurrent_enroll_of_one_key_is_one_row(): void
    {
        // The other request won the race: its row is already there when this one stores.
        RatingKey::query()->insert(['public_key' => $this->publicKey, 'enrolled_at' => now()]);

        $response = $this->enroll($this->body());

        $response->assertOk();
        $response->assertExactJson(['enrolled' => true]);
        $this->assertSame(1, RatingKey::count());
    }

    public function test_bad_challenge_cases(): void
    {
        // Expired: solved correctly, sent after the TTL.
        $body = $this->body();
        Carbon::setTestNow(now()->addSeconds((int) config('ratings.challenge_ttl') + 1));
        $this->assertBadChallenge($this->enroll($body), 'expired');
        Carbon::setTestNow();

        // Altered: one MAC character changed, then solved and signed honestly.
        $token = app(Puzzle::class)->issue()['token'];
        $macStart = strrpos($token, '.') + 1;
        $altered = substr_replace($token, $token[$macStart] === 'A' ? 'B' : 'A', $macStart, 1);
        $this->assertBadChallenge($this->enroll($this->body($altered)), 'altered');

        // Too easy: issued at 4 bits, the server now wants 8.
        $easy = app(Puzzle::class)->issue()['token'];
        $easyBody = $this->body($easy);
        config(['ratings.pow_bits' => 8]);
        $this->assertBadChallenge($this->enroll($easyBody), 'too easy');
        config(['ratings.pow_bits' => 4]);

        // A counter that doesn't solve the token.
        $body = $this->body();
        $body['counter'] = $this->failingCounter($body['token']);
        $this->assertBadChallenge($this->enroll($body), 'non-solving counter');

        $this->assertSame(0, RatingKey::count());
    }

    public function test_wrong_signature_is_401(): void
    {
        $body = $this->body();
        $other = sodium_crypto_sign_secretkey(sodium_crypto_sign_seed_keypair(hex2bin(
            '202122232425262728292a2b2c2d2e2f303132333435363738393a3b3c3d3e3f',
        )));
        $body['signature'] = Base64Url::encode(sodium_crypto_sign_detached(
            "lwtv-enroll:v1:{$body['token']}:{$body['publicKey']}",
            $other,
        ));

        $response = $this->enroll($body);

        $response->assertStatus(401);
        $this->assertSame('{"error":"invalid_signature"}', $response->getContent());
        $this->assertSame(0, RatingKey::count());
    }

    public function test_malformed_bodies_get_invalid_request(): void
    {
        $good = $this->body();
        $without = fn (string $field) => array_diff_key($good, [$field => true]);

        $cases = [
            'not JSON' => 'this is not json',
            'empty body' => '',
            'a JSON list' => json_encode(array_values($good)),
            'a JSON string' => '"hello"',
            'JSON null' => 'null',
            'too deep' => json_encode(['a' => [[[[[[[[1]]]]]]]]] + $good),
            'missing publicKey' => json_encode($without('publicKey')),
            'missing token' => json_encode($without('token')),
            'missing counter' => json_encode($without('counter')),
            'missing signature' => json_encode($without('signature')),
            'counter as an int' => json_encode(['counter' => (int) $good['counter']] + $good),
            'counter as null' => json_encode(['counter' => null] + $good),
            'counter not a number' => json_encode(['counter' => 'abc'] + $good),
            'counter with a leading zero' => json_encode(['counter' => '01'] + $good),
            'counter with a sign' => json_encode(['counter' => '+1'] + $good),
            'counter of 17 digits' => json_encode(['counter' => '12345678901234567'] + $good),
            'padded key' => json_encode(['publicKey' => $good['publicKey'].'='] + $good),
            'short key' => json_encode(['publicKey' => substr($good['publicKey'], 0, 42)] + $good),
            'key with a bad character' => json_encode(['publicKey' => '+'.substr($good['publicKey'], 1)] + $good),
            'key as an array' => json_encode(['publicKey' => [$good['publicKey']]] + $good),
            'padded signature' => json_encode(['signature' => $good['signature'].'=='] + $good),
            'short signature' => json_encode(['signature' => substr($good['signature'], 0, 85)] + $good),
            'token as an int' => json_encode(['token' => 12] + $good),
            'token too long' => json_encode(['token' => str_repeat('a', 257)] + $good),
        ];

        foreach ($cases as $why => $raw) {
            $response = $this->call('POST', '/api/enroll', [], [], [], [
                'CONTENT_TYPE' => 'application/json',
                'HTTP_ACCEPT' => 'application/json',
            ], $raw);

            $this->assertSame(422, $response->getStatusCode(), $why);
            $this->assertSame('{"error":"invalid_request"}', $response->getContent(), $why);
            $this->assertStringStartsWith('application/json', (string) $response->headers->get('Content-Type'), $why);
        }

        $this->assertSame(0, RatingKey::count());
    }

    public function test_a_failed_query_does_not_put_the_key_in_its_message(): void
    {
        try {
            DB::insert('insert into rating_keys (public_key, no_such_column) values (?, ?)', [$this->publicKey, 1]);
            $this->fail('The insert should throw.');
        } catch (QueryException $e) {
            $this->assertStringContainsString('rating_keys', $e->getMessage());
            $this->assertStringNotContainsString($this->publicKey, $e->getMessage());
        }
    }

    public function test_extra_fields_are_ignored(): void
    {
        $this->enroll($this->body() + ['note' => 'hello', 'showId' => 'x'])->assertStatus(201);
    }

    public function test_enroll_per_ip_limit(): void
    {
        config(['ratings.limits.enroll_per_ip' => 2]);

        $this->enroll($this->body())->assertStatus(201);
        $this->enroll($this->body())->assertOk();

        // Malformed: the limit is checked before the body is even read.
        $response = $this->call('POST', '/api/enroll', [], [], [], ['CONTENT_TYPE' => 'application/json'], 'nope');

        $response->assertStatus(429);
        $this->assertSame('{"error":"too_many_requests"}', $response->getContent());
        $retryAfter = (int) $response->headers->get('Retry-After');
        $this->assertGreaterThanOrEqual(1, $retryAfter);
        $this->assertLessThanOrEqual(3600, $retryAfter);

        // Another address has its own allowance.
        $this->withServerVariables(['REMOTE_ADDR' => '198.51.100.7'])
            ->enroll($this->body())->assertOk();
    }

    public function test_challenge_per_ip_limit(): void
    {
        config(['ratings.limits.challenge_per_ip' => 1]);

        $this->getJson('/api/enroll/challenge')->assertOk();
        $response = $this->getJson('/api/enroll/challenge');

        $response->assertStatus(429);
        $this->assertSame('{"error":"too_many_requests"}', $response->getContent());
        $this->assertTrue($response->headers->has('Retry-After'));
    }

    public function test_nothing_is_logged(): void
    {
        Log::spy();

        $this->enroll(['counter' => 1] + $this->body())->assertStatus(422);
        $bad = $this->body();
        $bad['counter'] = $this->failingCounter($bad['token']);
        $this->enroll($bad)->assertStatus(400);
        $this->enroll($this->body())->assertStatus(201);
        $this->getJson('/api/enroll/challenge')->assertOk();

        foreach (['emergency', 'alert', 'critical', 'error', 'warning', 'notice', 'info', 'debug', 'log', 'write', 'channel', 'stack', 'build'] as $method) {
            Log::shouldNotHaveReceived($method);
        }
    }

    /** A complete, valid enroll body, for a fresh token unless one is given. */
    private function body(?string $token = null): array
    {
        $token ??= app(Puzzle::class)->issue()['token'];

        return [
            'publicKey' => $this->publicKey,
            'token' => $token,
            'counter' => $this->solve($token),
            'signature' => Base64Url::encode(sodium_crypto_sign_detached(
                "lwtv-enroll:v1:{$token}:{$this->publicKey}",
                $this->secretKey,
            )),
        ];
    }

    private function solve(string $token): string
    {
        $puzzle = app(Puzzle::class);
        for ($counter = 0; ; $counter++) {
            if ($puzzle->solves($token, $this->publicKey, (string) $counter)) {
                return (string) $counter;
            }
        }
    }

    private function failingCounter(string $token): string
    {
        $puzzle = app(Puzzle::class);
        for ($counter = 0; ; $counter++) {
            if (! $puzzle->solves($token, $this->publicKey, (string) $counter)) {
                return (string) $counter;
            }
        }
    }

    private function enroll(array $body): TestResponse
    {
        return $this->postJson('/api/enroll', $body);
    }

    private function assertBadChallenge(TestResponse $response, string $why): void
    {
        $this->assertSame(400, $response->getStatusCode(), $why);
        $this->assertSame('{"error":"bad_challenge"}', $response->getContent(), $why);
    }
}
