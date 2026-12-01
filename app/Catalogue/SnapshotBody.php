<?php

namespace App\Catalogue;

/**
 * Encodes a decoded route response for storing and serving.
 *
 * json_decode(..., true) turns an empty JSON object into [], which would go
 * back out as an array. The dictionaries the contract defines as objects are
 * forced back to objects, so phones always get the documented shape.
 */
final class SnapshotBody
{
    public const CATALOGUE = 'catalogue';

    public const AVAILABILITY = 'availability';

    private const FLAGS = JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_PRESERVE_ZERO_FRACTION | JSON_THROW_ON_ERROR;

    /** @param array<string, mixed> $data */
    public static function encode(string $kind, array $data): string
    {
        if ($kind === self::CATALOGUE) {
            foreach (AppCatalogueContract::TERM_FIELDS as $field) {
                if (($data['terms'][$field] ?? null) === []) {
                    $data['terms'][$field] = new \stdClass;
                }
            }
        } else {
            foreach (['services', 'providers', 'regions', 'shows'] as $field) {
                if (($data[$field] ?? null) === []) {
                    $data[$field] = new \stdClass;
                }
            }
        }

        return json_encode($data, self::FLAGS);
    }
}
