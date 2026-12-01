<?php

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\ServesSnapshots;
use App\Models\CatalogueSnapshot;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class AvailabilityController extends Controller
{
    use ServesSnapshots;

    /**
     * The availability file from docs/api/app-catalogue-v1.md. Its ETag names
     * the catalogue it was cleaned against too, because a new catalogue can
     * change the stored file without a new availability data_version.
     */
    public function index(Request $request): Response
    {
        return $this->snapshotResponse(
            $request,
            CatalogueSnapshot::AVAILABILITY,
            fn (CatalogueSnapshot $snapshot) => "{$snapshot->data_version}.{$snapshot->catalogue_version}",
        );
    }
}
