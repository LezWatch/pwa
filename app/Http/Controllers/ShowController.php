<?php

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\ServesSnapshots;
use App\Models\CatalogueSnapshot;
use App\Models\Show;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Http\Request;
use Illuminate\View\View;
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

    public function page(): View
    {
        return view('shows', ['shows' => $this->sortedShows()]);
    }

    /** @return Collection<int, Show> */
    private function sortedShows(): Collection
    {
        return Show::query()->orderByRaw('title COLLATE NOCASE')->orderBy('id')->get();
    }
}
