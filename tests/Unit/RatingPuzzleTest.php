<?php

namespace Tests\Unit;

use App\Ratings\Puzzle;
use Illuminate\Support\Carbon;
use Tests\TestCase;

class RatingPuzzleTest extends TestCase
{
    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    private function puzzle(): Puzzle
    {
        return $this->app->make(Puzzle::class);
    }

    /** @return array<string, mixed> */
    private function pow(): array
    {
        return json_decode(file_get_contents(__DIR__.'/../Fixtures/ratings/vectors.json'), true, 512, JSON_THROW_ON_ERROR)['pow'];
    }

    public function test_issue_returns_a_token_and_the_configured_difficulty(): void
    {
        config(['ratings.pow_bits' => 12]);

        $issued = $this->puzzle()->issue();

        $this->assertSame(12, $issued['difficulty']);
        $this->assertMatchesRegularExpression('/\Av1\.\d+\.12\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}\z/', $issued['token']);
    }

    public function test_issued_token_is_valid_until_it_expires(): void
    {
        Carbon::setTestNow(Carbon::createFromTimestamp(1_800_000_000));
        $token = $this->puzzle()->issue()['token'];

        Carbon::setTestNow(Carbon::createFromTimestamp(1_800_000_599));
        $this->assertTrue($this->puzzle()->validToken($token));

        Carbon::setTestNow(Carbon::createFromTimestamp(1_800_000_601));
        $this->assertFalse($this->puzzle()->validToken($token));
    }

    public function test_altered_token_is_invalid(): void
    {
        Carbon::setTestNow(Carbon::createFromTimestamp(1_800_000_000));
        $token = $this->puzzle()->issue()['token'];
        $this->assertTrue($this->puzzle()->validToken($token));

        $fields = explode('.', $token);
        $this->assertCount(5, $fields);

        foreach (array_keys($fields) as $i) {
            $altered = $fields;
            $last = substr($altered[$i], -1);
            $altered[$i] = substr($altered[$i], 0, -1).($last === '1' ? '2' : '1');
            $this->assertFalse($this->puzzle()->validToken(implode('.', $altered)), "field $i");
        }
    }

    public function test_malformed_tokens_are_invalid(): void
    {
        Carbon::setTestNow(Carbon::createFromTimestamp(1_800_000_000));
        $token = $this->puzzle()->issue()['token'];
        [$v, $expires, $difficulty, $nonce, $mac] = explode('.', $token);

        foreach ([
            '',
            'v1',
            "$token.extra",
            "v1.$expires.$difficulty.$nonce",
            "v2.$expires.$difficulty.$nonce.$mac",
            "v1.0$expires.$difficulty.$nonce.$mac",
            "v1.$expires.0$difficulty.$nonce.$mac",
            "v1.+$expires.$difficulty.$nonce.$mac",
        ] as $bad) {
            $this->assertFalse($this->puzzle()->validToken($bad), $bad);
        }
    }

    public function test_token_easier_than_config_is_invalid(): void
    {
        Carbon::setTestNow(Carbon::createFromTimestamp(1_800_000_000));
        config(['ratings.pow_bits' => 18]);
        $token = $this->puzzle()->issue()['token'];
        $this->assertTrue($this->puzzle()->validToken($token));

        config(['ratings.pow_bits' => 20]);
        $this->assertFalse($this->puzzle()->validToken($token));
    }

    public function test_token_from_another_app_key_is_invalid(): void
    {
        Carbon::setTestNow(Carbon::createFromTimestamp(1_800_000_000));
        $token = $this->puzzle()->issue()['token'];

        config(['app.key' => 'base64:'.base64_encode(str_repeat('x', 32))]);
        $this->assertFalse($this->puzzle()->validToken($token));
    }

    public function test_fixture_counter_solves_and_other_does_not(): void
    {
        $p = $this->pow();

        $this->assertTrue($this->puzzle()->solves($p['token'], $p['publicKey'], (string) $p['solves']));
        $this->assertFalse($this->puzzle()->solves($p['token'], $p['publicKey'], (string) $p['fails']));
    }

    public function test_non_canonical_counters_never_solve(): void
    {
        $p = $this->pow();
        $solves = (string) $p['solves'];

        foreach (['0'.$solves, '00'.$solves, $solves.' ', ' '.$solves, '+'.$solves, '-'.$solves, '', '1e2', '12345678901234567'] as $bad) {
            $this->assertFalse($this->puzzle()->solves($p['token'], $p['publicKey'], $bad), var_export($bad, true));
        }
    }

    public function test_solves_uses_the_difficulty_in_the_token(): void
    {
        $p = $this->pow();
        $harder = preg_replace('/\Av1\.(\d+)\.8\./', 'v1.$1.255.', $p['token']);

        $this->assertNotSame($p['token'], $harder);
        $this->assertFalse($this->puzzle()->solves($harder, $p['publicKey'], (string) $p['solves']));
    }

    public function test_solution_is_bound_to_the_key(): void
    {
        $p = $this->pow();
        $other = 'c'.substr($p['publicKey'], 1);

        $this->assertFalse($this->puzzle()->solves($p['token'], $other, (string) $p['solves']));
    }
}
