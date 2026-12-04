<?php

namespace App\Ratings;

use Illuminate\Cache\RateLimiter;
use Illuminate\Support\Facades\Cache;
use PDOException;

/**
 * Hourly rate limits. The limiter key is the bucket plus a keyed hash of the
 * subject, so no raw IP or public key reaches the store. In a per-address
 * bucket (its name ends in `_per_ip`) the subject is first cut to the network
 * it counts for; see address().
 */
final class Limits
{
    private const DECAY_SECONDS = 3600;

    /** Buckets whose subject is a client address. */
    private const ADDRESS_BUCKET = '_per_ip';

    /** The 12-byte prefix of an IPv4-mapped IPv6 address, ::ffff:0:0/96. */
    private const IPV4_MAPPED = "\0\0\0\0\0\0\0\0\0\0\xff\xff";

    private const ATTEMPTS = 3;

    /** SQLITE_BUSY and SQLITE_LOCKED: primary result codes, so extended codes match too. */
    private const RETRYABLE = [5, 6];

    /**
     * The store increments in a DEFERRED transaction: a SELECT, then an UPDATE. A commit by
     * another connection between the two leaves a stale snapshot, and SQLite refuses the
     * upgrade with SQLITE_BUSY at once (busy_timeout can't wait that out). So the whole hit is
     * retried, each attempt in a fresh transaction with a fresh snapshot. Nothing is logged:
     * the subject never leaves this class.
     *
     * @throws RatingsException when the subject has passed its allowance for the bucket
     */
    public function hit(string $bucket, string $subject, int $perHour): void
    {
        for ($attempt = 1; ; $attempt++) {
            try {
                $this->attempt($bucket, $subject, $perHour);

                return;
            } catch (PDOException $e) {
                if ($attempt >= self::ATTEMPTS || ! self::retryable($e)) {
                    throw $e;
                }
                usleep(random_int(10_000, 50_000));
            }
        }
    }

    private function attempt(string $bucket, string $subject, int $perHour): void
    {
        $limiter = $this->limiter();
        $key = $this->key($bucket, $subject);

        if ($limiter->tooManyAttempts($key, $perHour)) {
            throw new RatingsException('too_many_requests', 429, max(1, $limiter->availableIn($key)));
        }

        $limiter->hit($key, self::DECAY_SECONDS);
    }

    /**
     * Forgets the subject's count in the bucket, so no counter outlives the data it guarded.
     * No retry: each forget is a single autocommit DELETE, which busy_timeout waits out.
     */
    public function clear(string $bucket, string $subject): void
    {
        $this->limiter()->clear($this->key($bucket, $subject));
    }

    /** QueryException extends PDOException and carries the driver's errorInfo. */
    private static function retryable(PDOException $e): bool
    {
        $code = $e->errorInfo[1] ?? null;

        return is_int($code) && in_array($code & 0xFF, self::RETRYABLE, true);
    }

    private function limiter(): RateLimiter
    {
        return new RateLimiter(Cache::store('ratings_limits'));
    }

    /**
     * The part of a client address a per-address limit counts. One IPv6 /64 is
     * usually one household or one host, and holds 2^64 addresses to rotate
     * through, so an IPv6 address counts as its /64. An IPv4 address counts
     * whole, and so does an IPv4-mapped one (::ffff:a.b.c.d), as that IPv4
     * address. The result is canonical, so every spelling of one network
     * matches. Anything that doesn't parse as an address is returned as it is.
     */
    public static function address(string $address): string
    {
        if (filter_var($address, FILTER_VALIDATE_IP) === false) {
            return $address;
        }

        $packed = (string) inet_pton($address);
        if (strlen($packed) === 16 && str_starts_with($packed, self::IPV4_MAPPED)) {
            $packed = substr($packed, 12);
        }

        if (strlen($packed) === 4) {
            return (string) inet_ntop($packed);
        }

        return inet_ntop(substr($packed, 0, 8).str_repeat("\0", 8)).'/64';
    }

    private function key(string $bucket, string $subject): string
    {
        if (str_ends_with($bucket, self::ADDRESS_BUCKET)) {
            $subject = self::address($subject);
        }

        $secret = hash_hmac('sha256', 'lwtv-ratings-limits', (string) config('app.key'), true);

        return $bucket.':'.substr(hash_hmac('sha256', $subject, $secret), 0, 32);
    }
}
