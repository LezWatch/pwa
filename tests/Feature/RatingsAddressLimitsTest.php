<?php

namespace Tests\Feature;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

/**
 * Every route with a per-address limit counts an IPv6 client per /64. Each route checks its
 * limit before it reads the body, so an empty request is enough: the first is let through
 * (and fails validation), the second from the same /64 is refused.
 */
class RatingsAddressLimitsTest extends TestCase
{
    use RefreshDatabase;

    /** @return array<string, array{string, string, string}> */
    public static function routes(): array
    {
        return [
            'challenge' => ['challenge_per_ip', 'GET', '/api/enroll/challenge'],
            'enroll' => ['enroll_per_ip', 'POST', '/api/enroll'],
            'vote' => ['votes_per_ip', 'POST', '/api/ratings'],
            'delete' => ['delete_per_ip', 'DELETE', '/api/ratings'],
        ];
    }

    private function sendFrom(string $address, string $method, string $uri): TestResponse
    {
        return $this->withServerVariables(['REMOTE_ADDR' => $address])->json($method, $uri, []);
    }

    #[DataProvider('routes')]
    public function test_one_64_shares_the_route_limit(string $bucket, string $method, string $uri): void
    {
        config(["ratings.limits.{$bucket}" => 1]);

        $this->assertNotSame(429, $this->sendFrom('2001:db8:1:2::1', $method, $uri)->status());
        $this->sendFrom('2001:db8:1:2:dead:beef:0:1', $method, $uri)->assertStatus(429);

        // The next /64 has its own allowance.
        $this->assertNotSame(429, $this->sendFrom('2001:db8:1:3::1', $method, $uri)->status());
    }

    #[DataProvider('routes')]
    public function test_an_ipv4_mapped_client_counts_as_its_ipv4_address(string $bucket, string $method, string $uri): void
    {
        config(["ratings.limits.{$bucket}" => 1]);

        $this->assertNotSame(429, $this->sendFrom('203.0.113.9', $method, $uri)->status());
        $this->sendFrom('::ffff:203.0.113.9', $method, $uri)->assertStatus(429);
        $this->assertNotSame(429, $this->sendFrom('203.0.113.10', $method, $uri)->status());
    }
}
