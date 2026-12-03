<?php

namespace App\Support;

/** The running app's version, which the release flow bumps only in package.json. */
final class AppVersion
{
    /** The `version` from a package.json, or null when the file or the field is missing or unreadable. */
    public static function fromPackageJson(string $path): ?string
    {
        $json = is_file($path) ? @file_get_contents($path) : false;
        if ($json === false) {
            return null;
        }

        $data = json_decode($json, true);
        $version = is_array($data) ? ($data['version'] ?? null) : null;

        return is_string($version) && $version !== '' ? $version : null;
    }
}
