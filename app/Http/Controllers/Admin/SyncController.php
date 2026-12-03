<?php

namespace App\Http\Controllers\Admin;

use App\Admin\SyncHealth;
use App\Catalogue\CatalogueSync;
use App\Catalogue\RunSummary;
use App\Catalogue\SyncAlreadyRunning;
use App\Http\Controllers\Controller;
use App\Models\SyncRun;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Illuminate\View\View;
use Throwable;

class SyncController extends Controller
{
    private const PER_PAGE = 50;

    public function index(Request $request): View
    {
        $failedOnly = $request->boolean('failed');

        $runs = SyncRun::query()
            ->when($failedOnly, fn ($q) => $q->failedOrStalled())
            ->orderByDesc('started_at')
            ->orderByDesc('id')
            ->limit(self::PER_PAGE)
            ->get();

        return view('admin.dashboard', [
            'runs' => $runs,
            'failedOnly' => $failedOnly,
            'health' => SyncHealth::now(),
            'clearable' => SyncRun::clearable()->count(),
            // For the footer's issue link, whatever the filter shows.
            'newestRun' => SyncRun::latest('started_at')->first(),
        ]);
    }

    public function sync(CatalogueSync $sync): RedirectResponse
    {
        return $this->runSync($sync, force: false);
    }

    /**
     * "Accept the drop once": lwtv:sync --force for staff without a shell.
     * Only when the newest finished run is a shrink refusal; anything else
     * (it failed some other way, or a later sync already succeeded) runs nothing.
     */
    public function force(Request $request, CatalogueSync $sync): RedirectResponse
    {
        $latest = SyncHealth::latestWithOutcome();

        if (! $latest?->isForceable()) {
            return redirect()->route('admin.dashboard')
                ->with('admin.error', "The newest sync wasn't refused for a drop, so there's nothing to accept. Nothing was run.");
        }

        // sync_runs never records who; the log does.
        Log::info('Admin forced a sync past the shrink guard', [
            'by' => $request->session()->get('admin.email'),
            'refused_run' => $latest->id,
            'refusal' => $latest->error,
        ]);

        return $this->runSync($sync, force: true);
    }

    public function clear(Request $request): RedirectResponse
    {
        $cleared = SyncRun::clearable()->delete();

        // sync_runs never records who; the log does.
        Log::info('Admin cleared the sync log', [
            'by' => $request->session()->get('admin.email'),
            'cleared' => $cleared,
        ]);

        return redirect()->route('admin.dashboard')
            ->with('admin.status', 'Cleared '.$cleared.' '.Str::plural('run', $cleared).'.');
    }

    private function runSync(CatalogueSync $sync, bool $force): RedirectResponse
    {
        // Two routes, each with a 30 s timeout and up to three tries, plus the
        // writes: about 200 s at worst. Give it room.
        set_time_limit(300);

        $back = redirect()->route('admin.dashboard');

        try {
            $run = $sync->run('admin', force: $force);
        } catch (SyncAlreadyRunning) {
            return $back->with('admin.error', 'A sync is already running. Check back in a minute.');
        } catch (Throwable $e) {
            // Already recorded on the run; keep it in the log too.
            report($e);

            return $back->with('admin.error', 'Sync failed: '.$e->getMessage());
        }

        if ($run->status === SyncRun::STATUS_FAILED) {
            return $back->with('admin.error', 'Sync failed: '.$run->error);
        }

        return $back->with('admin.status', RunSummary::for($run));
    }
}
