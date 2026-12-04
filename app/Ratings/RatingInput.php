<?php

namespace App\Ratings;

use Illuminate\Http\Request;
use JsonException;
use LogicException;

/**
 * Strict reader for ratings request bodies. No Laravel validator: each field's
 * JSON type is checked exactly, so 1.0 or "1" is not an int and a padded key
 * is not a key. Extra fields are ignored.
 */
final class RatingInput
{
    /** Canonical decimal, the same as Puzzle's: no sign, no leading zeros, at most 16 digits. */
    private const COUNTER = '/\A(0|[1-9][0-9]{0,15})\z/';

    /**
     * @param  array<string, string>  $rules  field name => rule name (key, signature, token, counter, show_id, stars, timestamp)
     * @return array<string, mixed> the ruled fields only
     *
     * @throws RatingsException invalid_request (422) for anything else
     */
    public static function fromRequest(Request $request, array $rules): array
    {
        try {
            $body = json_decode($request->getContent(), true, 8, JSON_THROW_ON_ERROR);
        } catch (JsonException) {
            throw self::invalid();
        }

        // A JSON object only: a list, string, number or null is not a body.
        if (! is_array($body) || ($body !== [] && array_is_list($body))) {
            throw self::invalid();
        }

        $fields = [];
        foreach ($rules as $field => $rule) {
            if (! array_key_exists($field, $body) || ! self::passes($rule, $body[$field])) {
                throw self::invalid();
            }
            $fields[$field] = $body[$field];
        }

        return $fields;
    }

    private static function passes(string $rule, mixed $value): bool
    {
        return match ($rule) {
            'key' => self::bytes($value, SODIUM_CRYPTO_SIGN_PUBLICKEYBYTES),
            'signature' => self::bytes($value, SODIUM_CRYPTO_SIGN_BYTES),
            'token' => is_string($value) && strlen($value) <= 256,
            'counter' => is_string($value) && preg_match(self::COUNTER, $value) === 1,
            'show_id' => is_int($value) && $value >= 1,
            'stars' => is_int($value) && $value >= 1 && $value <= 5,
            'timestamp' => is_int($value) && $value >= 0,
            default => throw new LogicException("unknown rule {$rule}"),
        };
    }

    private static function bytes(mixed $value, int $length): bool
    {
        return is_string($value)
            && ($decoded = Base64Url::decode($value)) !== null
            && strlen($decoded) === $length;
    }

    private static function invalid(): RatingsException
    {
        return new RatingsException('invalid_request', 422);
    }
}
