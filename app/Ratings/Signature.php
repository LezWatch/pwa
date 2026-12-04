<?php

namespace App\Ratings;

use SodiumException;

/** Ed25519 check for the ratings service. Never throws. */
final class Signature
{
    /** @param string $publicKey base64url, 32 raw bytes; $signature base64url, 64 raw bytes */
    public static function verify(string $publicKey, string $message, string $signature): bool
    {
        $key = Base64Url::decode($publicKey);
        $sig = Base64Url::decode($signature);

        if ($key === null || $sig === null
            || strlen($key) !== SODIUM_CRYPTO_SIGN_PUBLICKEYBYTES
            || strlen($sig) !== SODIUM_CRYPTO_SIGN_BYTES) {
            return false;
        }

        try {
            return sodium_crypto_sign_verify_detached($sig, $message, $key);
        } catch (SodiumException) {
            return false;
        }
    }
}
