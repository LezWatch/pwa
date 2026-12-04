<?php

namespace App\Ratings;

use Illuminate\Support\Carbon;

/**
 * Stateless proof-of-work puzzle for enrollment.
 *
 * Token: v1.{expires}.{difficulty}.{nonce}.{mac}. Nothing is stored server-side.
 * validToken() and solves() are separate checks; the controller calls both.
 */
final class Puzzle
{
    /** Canonical decimal: no sign, no leading zeros, at most 16 digits. Used for the counter and the token's integers. */
    private const DECIMAL = '/\A(0|[1-9][0-9]{0,15})\z/';

    /** @return array{token: string, difficulty: int} */
    public function issue(): array
    {
        $difficulty = (int) config('ratings.pow_bits');
        $expires = Carbon::now()->getTimestamp() + (int) config('ratings.challenge_ttl');
        $body = "v1.{$expires}.{$difficulty}.".Base64Url::encode(random_bytes(16));

        return ['token' => $body.'.'.$this->mac($body), 'difficulty' => $difficulty];
    }

    /** MAC, expiry and difficulty (at least the configured one). Never throws. */
    public function validToken(string $token): bool
    {
        $parsed = $this->parse($token);

        if ($parsed === null) {
            return false;
        }

        [$body, $expires, $difficulty, $mac] = $parsed;

        return hash_equals($this->mac($body), $mac)
            && Carbon::now()->getTimestamp() < $expires
            && $difficulty >= (int) config('ratings.pow_bits');
    }

    /** Whether the counter's hash has the token's own number of leading zero bits. Does not check the token. */
    public function solves(string $token, string $publicKey, string $counter): bool
    {
        $parsed = $this->parse($token);

        if ($parsed === null || preg_match(self::DECIMAL, $counter) !== 1) {
            return false;
        }

        $bits = $parsed[2];
        $hash = hash('sha256', "lwtv-pow:v1:{$token}:{$publicKey}:{$counter}", true);

        for ($i = 0; $bits > 0; $i++, $bits -= 8) {
            $mask = $bits >= 8 ? 0xFF : (0xFF << (8 - $bits)) & 0xFF;
            if ((ord($hash[$i]) & $mask) !== 0) {
                return false;
            }
        }

        return true;
    }

    /** @return array{0: string, 1: int, 2: int, 3: string}|null body, expires, difficulty, mac */
    private function parse(string $token): ?array
    {
        $fields = explode('.', $token);

        if (count($fields) !== 5 || $fields[0] !== 'v1'
            || preg_match(self::DECIMAL, $fields[1]) !== 1
            || preg_match(self::DECIMAL, $fields[2]) !== 1) {
            return null;
        }

        $difficulty = (int) $fields[2];

        // A hash only has 256 bits.
        if ($difficulty > 256) {
            return null;
        }

        return [implode('.', array_slice($fields, 0, 4)), (int) $fields[1], $difficulty, $fields[4]];
    }

    private function mac(string $body): string
    {
        $key = hash_hmac('sha256', 'lwtv-enroll-challenge', (string) config('app.key'), true);

        return Base64Url::encode(hash_hmac('sha256', $body, $key, true));
    }
}
