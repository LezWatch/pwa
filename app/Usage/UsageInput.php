<?php

namespace App\Usage;

use App\Ratings\RatingsException;
use Illuminate\Http\Request;
use JsonException;

/**
 * Strict reader for the usage bodies. Every field is checked by its exact JSON type, and
 * a body with any field beyond the expected ones is refused: nothing the server didn't ask
 * for, such as an ID, can be counted by mistake. Failures are RatingsExceptions, so they
 * render as {"error": "invalid_request"} and are never reported, as the ratings' are.
 */
final class UsageInput
{
    /** Feature flags a weekly ping may carry: a feature was used, never what was chosen. */
    public const FEATURES = ['filters', 'show', 'watched', 'rated', 'backup', 'help', 'search', 'tonight'];

    /** The kinds an error is sorted into on the phone. */
    public const KINDS = ['catalogue', 'store', 'rating', 'worker', 'other'];

    /** MAJOR.MINOR.PATCH, no leading zeros, no pre-release or build text. */
    private const VERSION = '/\A(0|[1-9][0-9]{0,4})\.(0|[1-9][0-9]{0,4})\.(0|[1-9][0-9]{0,4})\z/';

    /**
     * @return array{version: string, installed: bool, features: list<string>}
     *
     * @throws RatingsException invalid_request (422)
     */
    public static function ping(Request $request): array
    {
        $body = self::body($request, ['version', 'installed', 'features']);

        if (! is_bool($body['installed'])) {
            throw self::invalid();
        }

        return [
            'version' => self::version($body['version']),
            'installed' => $body['installed'],
            'features' => self::fromList($body['features'], self::FEATURES, allowEmpty: true),
        ];
    }

    /**
     * @return array{version: string, kinds: list<string>}
     *
     * @throws RatingsException invalid_request (422)
     */
    public static function errors(Request $request): array
    {
        $body = self::body($request, ['version', 'kinds']);

        return [
            'version' => self::version($body['version']),
            'kinds' => self::fromList($body['kinds'], self::KINDS, allowEmpty: false),
        ];
    }

    /**
     * A JSON object with exactly these fields.
     *
     * @param  list<string>  $fields
     * @return array<string, mixed>
     */
    private static function body(Request $request, array $fields): array
    {
        try {
            $body = json_decode($request->getContent(), true, 4, JSON_THROW_ON_ERROR);
        } catch (JsonException) {
            throw self::invalid();
        }

        if (! is_array($body) || array_is_list($body)) {
            throw self::invalid();
        }

        $keys = array_keys($body);
        sort($keys);
        $expected = $fields;
        sort($expected);
        if ($keys !== $expected) {
            throw self::invalid();
        }

        return $body;
    }

    private static function version(mixed $value): string
    {
        if (! is_string($value) || preg_match(self::VERSION, $value) !== 1) {
            throw self::invalid();
        }

        return $value;
    }

    /**
     * A JSON array of names from the fixed list, each at most once.
     *
     * @param  list<string>  $allowed
     * @return list<string>
     */
    private static function fromList(mixed $value, array $allowed, bool $allowEmpty): array
    {
        if (! is_array($value) || ! array_is_list($value) || (! $allowEmpty && $value === [])) {
            throw self::invalid();
        }

        foreach ($value as $name) {
            if (! is_string($name) || ! in_array($name, $allowed, true)) {
                throw self::invalid();
            }
        }

        if (count(array_unique($value)) !== count($value)) {
            throw self::invalid();
        }

        return $value;
    }

    private static function invalid(): RatingsException
    {
        return new RatingsException('invalid_request', 422);
    }
}
