<?php

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\ServesSnapshots;
use App\Models\CatalogueSnapshot;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class ShowController extends Controller
{
    use ServesSnapshots;

    /** The catalogue from docs/api/app-catalogue-v1.md, as last synced. */
    public function index(Request $request): Response
    {
        return $this->snapshotResponse(
            $request,
            CatalogueSnapshot::CATALOGUE,
            fn (CatalogueSnapshot $snapshot) => $snapshot->data_version,
        );
    }
}
