<?php

namespace App\Ratings;

use Illuminate\Cache\RateLimiter;
use Illuminate\Support\Facades\Cache;

/**
 * Hourly rate limits. The limiter key is the bucket plus a keyed hash of the
 * subject, so no raw IP or public key reaches the store.
 */
final class Limits
{
    private const DECAY_SECONDS = 3600;

    /** @throws RatingsException when the subject has passed its allowance for the bucket */
    public function hit(string $bucket, string $subject, int $perHour): void
    {
        $limiter = $this->limiter();
        $key = $this->key($bucket, $subject);

        if ($limiter->tooManyAttempts($key, $perHour)) {
            throw new RatingsException('too_many_requests', 429, max(1, $limiter->availableIn($key)));
        }

        $limiter->hit($key, self::DECAY_SECONDS);
    }

    /** Forgets the subject's count in the bucket, so no counter outlives the data it guarded. */
    public function clear(string $bucket, string $subject): void
    {
        $this->limiter()->clear($this->key($bucket, $subject));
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
