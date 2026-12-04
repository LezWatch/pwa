<?php

namespace App\Ratings;

/** Unpadded base64url (RFC 4648 section 5), strict on decode. */
final class Base64Url
{
    public static function encode(string $bytes): string
    {
        return rtrim(strtr(base64_encode($bytes), '+/', '-_'), '=');
    }

    /** Returns null for padding, characters outside A-Za-z0-9-_, an impossible length, or a non-canonical spelling. */
    public static function decode(string $s): ?string
    {
        if (preg_match('/\A[A-Za-z0-9_-]*\z/', $s) !== 1 || strlen($s) % 4 === 1) {
            return null;
        }

        $decoded = base64_decode(strtr($s, '-_', '+/'), true);

        // Reject non-canonical spellings: the spare low bits of the last character must be zero.
        if ($decoded === false || self::encode($decoded) !== $s) {
            return null;
        }

        return $decoded;
    }
}
