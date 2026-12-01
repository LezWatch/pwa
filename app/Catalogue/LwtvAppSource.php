<?php

namespace App\Catalogue;

use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\RequestException;
use Illuminate\Support\Facades\Http;
use Throwable;

/**
 * Reads GET {api_url}/wp-json/lwtv/v2/app/catalogue and /availability.
 *
 * Both are pinned to ?schema=1, so a schema bump on WordPress keeps serving
 * this build the shape it knows until the PWA moves.
 */
class LwtvAppSource implements CatalogueSource
{
    public const CATALOGUE_PATH = '/wp-json/lwtv/v2/app/catalogue';

    public const AVAILABILITY_PATH = '/wp-json/lwtv/v2/app/availability';

    public const SCHEMA = AppCatalogueContract::SCHEMA_VERSION;

    public function catalogue(): array
    {
        return $this->fetch(self::CATALOGUE_PATH);
    }

    public function availability(): array
    {
        return $this->fetch(self::AVAILABILITY_PATH);
    }

    /** @return array<string, mixed> */
    private function fetch(string $path): array
    {
        $url = config('lwtv.api_url').$path;

        try {
            $response = Http::withOptions(['verify' => config('lwtv.verify_tls')])
                ->timeout(config('lwtv.timeout'))
                ->retry(config('lwtv.retry_delays'), when: $this->isWorthRetrying(...), throw: false)
                ->acceptJson()
                ->get($url, ['schema' => self::SCHEMA]);
        } catch (ConnectionException $e) {
            throw new CatalogueUnavailable("Could not reach {$url}: {$e->getMessage()}", previous: $e);
        }

        if (! $response->successful()) {
            throw new CatalogueUnavailable("{$url} returned HTTP {$response->status()}.");
        }

        // A maintenance page, a list or a bare value is a fetch problem, not
        // a contract failure with a thousand violations.
        $data = json_decode($response->body(), true);
        if (! is_array($data) || array_is_list($data)) {
            throw new CatalogueUnavailable("{$url} did not return a JSON object.");
        }

        return $data;
    }

    /**
     * Retry what might pass on a second try: the site unreachable, a server
     * error, or rate limiting. A 404 or 403 won't fix itself.
     */
    private function isWorthRetrying(Throwable $e): bool
    {
        if ($e instanceof ConnectionException) {
            return true;
        }

        return $e instanceof RequestException
            && ($e->response->serverError() || $e->response->status() === 429);
    }
}
