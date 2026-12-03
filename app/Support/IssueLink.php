<?php

namespace App\Support;

/**
 * A link that opens a new GitHub issue with what the admin knows already filled in.
 * Issues are public, so callers pass only what is safe to publish: never the admin
 * path, a URL or a signed-in email.
 */
final class IssueLink
{
    /**
     * @param  string  $repository  e.g. https://github.com/LezWatch/pwa
     * @param  array<string, ?string>  $context  label => value; empty values are left out
     */
    public static function url(string $repository, array $context): string
    {
        $lines = [];
        foreach ($context as $label => $value) {
            if ($value !== null && $value !== '') {
                $lines[] = "{$label}: {$value}";
            }
        }

        $body = "What went wrong, and what did you expect?\n\n\n";
        if ($lines !== []) {
            $body .= "---\n".implode("\n", $lines)."\n";
        }

        return rtrim($repository, '/').'/issues/new?'.http_build_query(['body' => $body], '', '&', PHP_QUERY_RFC3986);
    }
}
