<?php

namespace App\Ratings;

/** Unpadded base64url (RFC 4648 section 5), strict on decode. */
final class Base64Url
{
    public static function encode(string $bytes): string
    {
        return rtrim(strtr(base64_encode($bytes), '+/', '-_'), '=');
    }

    /** Returns null for padding, characters outside A-Za-z0-9-_, or an impossible length. */
    public static function decode(string $s): ?string
    {
        if (preg_match('/\A[A-Za-z0-9_-]*\z/', $s) !== 1 || strlen($s) % 4 === 1) {
            return null;
        }

        $decoded = base64_decode(strtr($s, '-_', '+/'), true);

        return $decoded === false ? null : $decoded;
    }
}
