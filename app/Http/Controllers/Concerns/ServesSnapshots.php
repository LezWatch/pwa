<?php

namespace App\Http\Controllers\Concerns;

use App\Models\CatalogueSnapshot;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Serves a stored route response as it was checked, with an ETag so a phone
 * that already has this version gets a 304 instead of the whole file.
 */
trait ServesSnapshots
{
    /** @param callable(CatalogueSnapshot): string $etag */
    protected function snapshotResponse(Request $request, string $kind, callable $etag): Response
    {
        $snapshot = CatalogueSnapshot::of($kind);

        // Before the first sync, tell the phone to keep what it has rather
        // than hand it an empty catalogue to store.
        if ($snapshot === null) {
            return response()->json(['error' => 'not_synced'], 503, ['Retry-After' => '3600']);
        }

        $response = response($snapshot->body, 200, ['Content-Type' => 'application/json'])
            ->setEtag($etag($snapshot))
            ->setCache(['no_cache' => true]);

        $response->isNotModified($request);

        return $response;
    }
}
