<?php

namespace Tests\Unit;

use App\Ratings\Limits;
use App\Ratings\RatingsException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

/** Per-address buckets count an IPv6 address per /64, and an IPv4 address whole. */
class RatingLimitsAddressTest extends TestCase
{
    use RefreshDatabase;

    /** @return array<string, array{string, string}> */
    public static function sameCounter(): array
    {
        return [
            'two hosts in one /64' => ['2001:db8:1:2::1', '2001:db8:1:2:ffff:ffff:ffff:ffff'],
            'compressed and expanded spelling' => ['2001:db8::1', '2001:0db8:0000:0000:0000:0000:0000:0001'],
            'upper and lower case' => ['2001:DB8:AB::1', '2001:db8:ab::9'],
            'IPv4-mapped and plain IPv4' => ['::ffff:203.0.113.9', '203.0.113.9'],
            'IPv4-mapped in hex' => ['::ffff:cb00:7109', '203.0.113.9'],
        ];
    }

    /** @return array<string, array{string, string}> */
    public static function separateCounters(): array
    {
        return [
            'neighbouring /64s' => ['2001:db8:1:2::1', '2001:db8:1:3::1'],
            'two IPv4 addresses in one /24' => ['203.0.113.9', '203.0.113.10'],
            'two IPv4-mapped addresses' => ['::ffff:203.0.113.9', '::ffff:203.0.113.10'],
            'IPv4 and an IPv6 /64 holding the same bytes' => ['203.0.113.9', 'cb00:7109::1'],
        ];
    }

    #[DataProvider('sameCounter')]
    public function test_addresses_share_a_counter(string $first, string $second): void
    {
        $limits = new Limits;
        $limits->hit('votes_per_ip', $first, 1);

        $this->expectException(RatingsException::class);
        $limits->hit('votes_per_ip', $second, 1);
    }

    #[DataProvider('separateCounters')]
    public function test_addresses_keep_their_own_counters(string $first, string $second): void
    {
        $limits = new Limits;
        $limits->hit('votes_per_ip', $first, 1);
        $limits->hit('votes_per_ip', $second, 1);

        $this->addToAssertionCount(1);
    }

    public function test_an_ipv4_address_keeps_its_full_value(): void
    {
        $this->assertSame('203.0.113.9', Limits::address('203.0.113.9'));
        $this->assertSame('203.0.113.9', Limits::address('::ffff:203.0.113.9'));
    }

    public function test_an_ipv6_address_is_cut_to_its_64(): void
    {
        $this->assertSame('2001:db8:1:2::/64', Limits::address('2001:0DB8:0001:0002:abcd:ef01:2345:6789'));
        $this->assertSame('::/64', Limits::address('::1'));
    }

    public function test_an_unparseable_address_is_used_as_it_is(): void
    {
        foreach (['', 'not-an-ip', 'fe80::1%eth0', '203.0.113.9/24'] as $subject) {
            $this->assertSame($subject, Limits::address($subject));
        }
    }

    public function test_other_buckets_are_not_cut(): void
    {
        $limits = new Limits;
        $limits->hit('votes_per_key', '2001:db8:1:2::1', 1);
        $limits->hit('votes_per_key', '2001:db8:1:2::2', 1);

        $this->addToAssertionCount(1);
    }

    public function test_no_raw_address_or_network_reaches_the_store(): void
    {
        (new Limits)->hit('votes_per_ip', '2001:db8:1:2::1', 30);

        foreach (DB::table('ratings_limits')->get() as $row) {
            foreach (['2001:db8', '2001:db8:1:2::'] as $raw) {
                $this->assertStringNotContainsString($raw, $row->key);
                $this->assertStringNotContainsString($raw, (string) $row->value);
            }
        }
    }

    public function test_clear_uses_the_same_counter(): void
    {
        $limits = new Limits;
        $limits->hit('delete_per_ip', '2001:db8:1:2::1', 1);
        $limits->clear('delete_per_ip', '2001:db8:1:2::2');
        $limits->hit('delete_per_ip', '2001:db8:1:2::3', 1);

        $this->addToAssertionCount(1);
    }
}
