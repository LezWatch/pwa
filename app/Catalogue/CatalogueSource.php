<?php

namespace App\Catalogue;

/**
 * Where the app catalogue comes from: the two routes in
 * docs/api/app-catalogue-v1.md, decoded but not yet checked.
 */
interface CatalogueSource
{
    /**
     * @return array<string, mixed> the decoded catalogue response
     *
     * @throws CatalogueUnavailable when the route can't be fetched or isn't a JSON object
     */
    public function catalogue(): array;

    /**
     * @return array<string, mixed> the decoded availability response
     *
     * @throws CatalogueUnavailable when the route can't be fetched or isn't a JSON object
     */
    public function availability(): array;
}
