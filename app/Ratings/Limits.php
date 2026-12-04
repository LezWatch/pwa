<?php

namespace App\Ratings;

use Illuminate\Cache\RateLimiter;
use Illuminate\Support\Facades\Cache;
use PDOException;

/**
 * Hourly rate limits. The limiter key is the bucket plus a keyed hash of the
 * subject, so no raw IP or public key reaches the store.
 */
final class Limits
{
    private const DECAY_SECONDS = 3600;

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

    private function key(string $bucket, string $subject): string
    {
        $secret = hash_hmac('sha256', 'lwtv-ratings-limits', (string) config('app.key'), true);

        return $bucket.':'.substr(hash_hmac('sha256', $subject, $secret), 0, 32);
    }
}
